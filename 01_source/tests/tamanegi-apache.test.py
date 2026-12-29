"""Apache直接配置の設定契約と、利用可能なローカルApacheでの公開制限を検証。実サーバーは操作しない。"""
import base64
import grp
import os
from pathlib import Path
import pwd
import shutil
import socket
import subprocess
import tempfile
import time
import unittest
from urllib.request import Request, urlopen
from urllib.error import HTTPError

ROOT = Path(__file__).resolve().parents[2]
EXAMPLES = ROOT / '01_source/deploy/tamanegi-apache'


class ConfigurationTest(unittest.TestCase):
    def test_paths_and_authentication_boundary(self):
        ssh = (EXAMPLES / '60-kptc-upload.conf.example').read_text()
        web = (EXAMPLES / 'calendar-directory.conf.example').read_text()
        auth = (EXAMPLES / 'calendar-auth.conf.example').read_text()
        self.assertIn('ChrootDirectory /var/www/html/Calendar', ssh)
        self.assertIn('ForceCommand internal-sftp -d /data -u 0022', ssh)
        for setting in ['AuthenticationMethods publickey', 'PasswordAuthentication no', 'DisableForwarding yes', 'PermitTTY no']:
            self.assertIn(setting, ssh)
        self.assertIn('<Directory "/var/www/html/Calendar/data">', web)
        self.assertEqual(web.count('AllowOverride None'), 2)
        self.assertIn('Require all denied', web)
        self.assertIn('^(public-availability|public-holidays)\\.json$', web)
        self.assertIn('SetHandler default-handler', web)
        self.assertIn('-FollowSymLinks -SymLinksIfOwnerMatch', web)
        self.assertIn('AcceptPathInfo Off', web)
        self.assertIn('Require expr', web)
        self.assertIn('ForceType application/json', web)
        self.assertIn('Require valid-user', web)
        self.assertNotIn('Require all granted', web)
        self.assertNotIn('Alias ', web)
        self.assertIn('AuthType Basic', auth)
        self.assertIn('/REPLACE_WITH_EXISTING_PASSWORD_FILE_OUTSIDE_WEBROOT', auth)
        self.assertIn('KPTC_AVAILABILITY_SFTP_DIRECTORY=/data', (ROOT / 'docker/publisher/publisher.env.example').read_text())
        self.assertIn('/srv/kptc-calendar/data:/var/lib/kptc-public:ro', (ROOT / 'compose.tamanegi.yaml').read_text(), 'Docker compatibility is unchanged')


HTTPD = shutil.which('httpd') or shutil.which('apache2')
HTPASSWD = shutil.which('htpasswd')
MODULES = next((p for p in [Path('/usr/libexec/apache2'), Path('/usr/lib/apache2/modules')] if (p / 'mod_auth_basic.so').is_file()), None)


@unittest.skipUnless(HTTPD and HTPASSWD and MODULES, 'Apache and its test modules are not installed')
class ApacheHTTPTest(unittest.TestCase):
    def test_direct_json_authentication_and_uploaded_file_rejection(self):
        with tempfile.TemporaryDirectory(prefix='kptc-apache-') as directory:
            base = Path(directory).resolve()
            base.chmod(0o755)
            calendar = base / 'www/Calendar'
            data = calendar / 'data'
            data.mkdir(parents=True)
            for p in [base / 'www', calendar, data]:
                p.chmod(0o755)
            (calendar / 'index.html').write_text('<h1>Calendar test</h1>')
            (calendar / '.htaccess').write_text('Require all granted\n')
            (calendar / 'test.php').write_text('<?php echo "DO-NOT-EXECUTE"; ?>')
            for name in ['public-availability.json', 'public-holidays.json']:
                (data / name).write_text('{"test":"' + name + '"}')
            # JSON受信者が置いた設定やコードをWebサーバーが採用しないことを確認。
            for name, body in {'.htaccess':'Require all granted\n', 'test.php':'<?php echo "DO-NOT-EXECUTE"; ?>',
                               'other.json':'{"private":true}', '.public-availability.json.upload':'incomplete',
                               '.env':'TEST_ONLY=1'}.items():
                (data / name).write_text(body)
            nested = data / 'nested'
            nested.mkdir()
            (nested / 'public-availability.json').write_text('{"nested":true}')
            password_file = base / 'test-passwords'
            hashed = subprocess.run([HTPASSWD, '-bn', 'test-user', 'test-password'], check=True, capture_output=True, text=True).stdout
            password_file.write_text(hashed)
            password_file.chmod(0o644)
            auth_file = base / 'calendar-auth.conf'
            auth_file.write_text((EXAMPLES / 'calendar-auth.conf.example').read_text().replace(
                '/REPLACE_WITH_EXISTING_PASSWORD_FILE_OUTSIDE_WEBROOT', str(password_file)))
            web_file = base / 'calendar-directory.conf'
            web_file.write_text((EXAMPLES / 'calendar-directory.conf.example').read_text()
                                .replace('/var/www/html/Calendar', str(calendar))
                                .replace('/etc/apache2/kptc-calendar-auth.conf', str(auth_file)))
            with socket.socket() as reservation:
                reservation.bind(('127.0.0.1', 0))
                port = reservation.getsockname()[1]
            modules = ['mpm_prefork', 'unixd', 'authn_core', 'authn_file', 'authz_core', 'authz_user', 'auth_basic', 'headers', 'dir']
            loaded = subprocess.run([HTTPD, '-l'], check=True, capture_output=True, text=True).stdout
            load_lines = []
            for name in modules:
                if f'mod_{name}.c' not in loaded:
                    load_lines.append(f'LoadModule {name}_module "{MODULES / ("mod_" + name + ".so")}"')
            user = pwd.getpwuid(os.getuid()).pw_name if os.getuid() else ('_www' if os.uname().sysname == 'Darwin' else 'www-data')
            configuration = base / 'httpd.conf'
            configuration.write_text('\n'.join([
                f'ServerRoot "{base}"', f'Listen 127.0.0.1:{port}', 'ServerName 127.0.0.1',
                *load_lines, f'User {user}', f'Group {grp.getgrgid(pwd.getpwnam(user).pw_gid).gr_name}',
                f'PidFile "{base / "httpd.pid"}"', f'ErrorLog "{base / "error.log"}"',
                f'DefaultRuntimeDir "{base}"', f'Mutex "file:{base}" default',
                f'DocumentRoot "{base / "www"}"', 'DirectoryIndex index.html',
                '<Directory />', 'AllowOverride None', 'Require all denied', '</Directory>',
                f'Include "{web_file}"', '',
            ]))
            checked = subprocess.run([HTTPD, '-t', '-f', str(configuration)], capture_output=True, text=True)
            self.assertEqual(checked.returncode, 0, checked.stderr)
            with (base / 'startup.log').open('w') as log:
                process = subprocess.Popen([HTTPD, '-X', '-f', str(configuration)], stdout=log, stderr=log)
                try:
                    for _ in range(100):
                        if process.poll() is not None:
                            self.fail((base / 'startup.log').read_text() + '\n' + ((base / 'error.log').read_text() if (base / 'error.log').exists() else ''))
                        try:
                            with socket.create_connection(('127.0.0.1', port), timeout=.1):
                                break
                        except OSError:
                            time.sleep(.05)
                    else:
                        self.fail('Local Apache startup timed out')
                    def get(path, authenticated=False, method='GET'):
                        headers = {'Authorization': 'Basic ' + base64.b64encode(b'test-user:test-password').decode()} if authenticated else {}
                        try:
                            response = urlopen(Request(f'http://127.0.0.1:{port}/Calendar/' + path, headers=headers, method=method), timeout=5)
                        except HTTPError as error:
                            response = error
                        with response:
                            return response.status, response.headers, response.read()
                    for name in ['public-availability.json', 'public-holidays.json']:
                        status, headers, _ = get('data/' + name)
                        self.assertEqual(status, 401)
                        self.assertIn('Basic', headers['WWW-Authenticate'])
                        status, headers, body = get('data/' + name, True)
                        self.assertEqual(status, 200)
                        self.assertIn('application/json', headers['Content-Type'])
                        self.assertIn('no-store', headers['Cache-Control'])
                        self.assertEqual(body, (data / name).read_bytes())
                        self.assertEqual(get('data/' + name, True, 'HEAD')[0], 200)
                    self.assertEqual(get('index.html')[0], 401)
                    self.assertEqual(get('index.html', True)[0], 200)
                    self.assertEqual(get('.htaccess', True)[0], 403)
                    self.assertEqual(get('test.php', True)[0], 403)
                    for name in ['test.php', 'other.json', '.htaccess', '.env', '.public-availability.json.upload']:
                        self.assertEqual(get('data/' + name, True)[0], 403, name)
                    self.assertEqual(get('data/', True)[0], 403)
                    self.assertEqual(get('data/nested/public-availability.json', True)[0], 403)
                    self.assertIn(get('data/public-availability.json/extra', True)[0], [403,404])
                    self.assertIn(get('data/public-availability.json', True, 'POST')[0], [403,405])
                    (data / 'public-availability.json').unlink()
                    (data / 'public-availability.json').symlink_to(password_file)
                    self.assertEqual(get('data/public-availability.json', True)[0], 403)
                finally:
                    process.terminate()
                    try:
                        process.wait(timeout=5)
                    except subprocess.TimeoutExpired:
                        process.kill(); process.wait()


if __name__ == '__main__':
    unittest.main()
