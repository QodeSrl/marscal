import type { Me } from "@marscal/contracts";
import { Link } from "react-router";
import { useT } from "../i18n";
import { useMe } from "../session";
import { buttonClass } from "./ui";

export const TEAM_UPGRADE_PATH = "/app/billing?upgrade=1";

function canOpenBilling(me: Me) {
  return (
    me.deployment === "cloud" &&
    me.isAdmin &&
    !(me.authMethod === "email" && me.security.enrollmentRequired)
  );
}

export function canUpgradeTeam(me: Me) {
  return canOpenBilling(me) && me.canUpgradeTeam === true;
}

/** When a Team feature is unavailable, existing customers may need Billing instead. */
export function TeamAccessLink({
  fallbackLabel,
  onClick,
}: {
  fallbackLabel: string;
  onClick?: () => void;
}) {
  const me = useMe();
  const t = useT();
  if (!canOpenBilling(me)) return null;
  const upgrade = canUpgradeTeam(me);
  return (
    <Link
      className={buttonClass({ size: "sm", variant: upgrade ? "primary" : "secondary" })}
      to={upgrade ? TEAM_UPGRADE_PATH : "/app/billing"}
      onClick={onClick}
    >
      {upgrade ? t("nav.upgradeTeam") : fallbackLabel}
    </Link>
  );
}
