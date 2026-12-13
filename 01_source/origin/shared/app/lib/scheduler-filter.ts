import type { Member } from "./group-watcher-api";

/** 表示条件だけを扱い、共有予定や認証情報は変更しません。候補は検索文字で隠しません。 */
export function calendarMemberFilter(members: Member[], group: string, selectedMemberId: string, search: string) {
  const options = members.filter(member => group === "すべてのグループ" || member.group === group);
  const activeMemberId = options.some(member => member.id === selectedMemberId) ? selectedMemberId : "";
  const query = search.trim().toLowerCase();
  const visible = options.filter(member => (!activeMemberId || member.id === activeMemberId)
    && (!query || `${member.name} ${member.group}`.toLowerCase().includes(query)));
  return { options, activeMemberId, visible };
}

/** 個人選択を優先し、全員表示の場合は従来の内部主体・先頭ユーザーの順に戻します。 */
export function defaultScheduleMemberId(members: Member[], selectedMemberId: string, currentUserId: string | null): string {
  return members.find(member => member.id === selectedMemberId)?.id
    ?? members.find(member => member.id === currentUserId)?.id
    ?? members[0]?.id ?? "";
}
