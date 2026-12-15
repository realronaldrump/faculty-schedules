// Shared by the client and access service. Keep in sync with firestore.rules.
export const OWNER_UID = "fjQuh4iAMFYi8URf35Yv5RRijKw2";
export const REQUESTS_PAGE = "admin/access-requests";

const OWNER_ONLY_PAGE_IDS = new Set(["admin/user-activity", "admin/accounts"]);

export const isOwnerUid = (uid) => typeof uid === "string" && uid === OWNER_UID;

export const isOwnerOnlyPageId = (pageId) => OWNER_ONLY_PAGE_IDS.has(pageId);

export function canViewPage(page, { isOwner, delegated }) {
  if (isOwnerOnlyPageId(page)) return Boolean(isOwner);
  if (page === REQUESTS_PAGE) return Boolean(isOwner || delegated);
  return true;
}
