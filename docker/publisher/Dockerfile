FROM python:3.13-slim-bookworm

RUN apt-get update \
    && apt-get install -y --no-install-recommends openssh-client passwd \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --gid 1000 kptc-publisher \
    && useradd --uid 1000 --gid 1000 --create-home --home-dir /home/kptc-publisher --shell /usr/sbin/nologin --no-log-init kptc-publisher \
    && mkdir -p /var/lib/kptc-public /var/lib/kptc-publish-status \
    && chown -R 1000:1000 /var/lib/kptc-public /var/lib/kptc-publish-status
COPY 01_source/publisher/delivery.py /opt/kptc/delivery.py
ENV HOME=/home/kptc-publisher PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
USER 1000:1000
# 数値UIDだけではOpenSSHを実行できないため、登録済みユーザーとSSH設定展開を検査します。
# ssh -Gは設定の表示だけで、サーバーへの接続・ファイル送信は行いません。
RUN python -c "import grp, os, pwd, subprocess; assert os.getuid() == 1000 and os.getgid() == 1000; user = pwd.getpwuid(os.getuid()); assert user.pw_name == 'kptc-publisher' and user.pw_gid == 1000; assert grp.getgrgid(os.getgid()).gr_name == 'kptc-publisher'; assert user.pw_dir == os.environ['HOME'] == '/home/kptc-publisher'; subprocess.run(['ssh', '-G', '-F', '/dev/null', '-o', 'BatchMode=yes', 'kptc-upload@localhost'], check=True, stdout=subprocess.DEVNULL)"
HEALTHCHECK --interval=60s --timeout=5s --start-period=90s --retries=3 \
    CMD python /opt/kptc/delivery.py --health || exit 1
ENTRYPOINT ["python", "/opt/kptc/delivery.py"]
