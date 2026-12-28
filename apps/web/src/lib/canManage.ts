import { isAdminRole, useMyRole } from "./admin";
import { useAuth } from "./auth";

/** True for administrators and for the owner of a thing; the server enforces the same rule. */
export function useCanManage() {
  const { me } = useAuth();
  const admin = isAdminRole(useMyRole());
  return (...owners: (string | undefined)[]) => admin || (!!me && owners.includes(me.id));
}
