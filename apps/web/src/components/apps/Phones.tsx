import type { Device } from "@marscal/contracts";
import { DateTime } from "luxon";
import { useState } from "react";
import { api } from "../../api";
import { useDateTime, useT } from "../../i18n";
import { useMe } from "../../session";
import { Icon } from "../icons";
import { apiErrorText, useRelative } from "../teams/util";
import { ErrorNote, OverflowMenu, useConfirm, useLoad, useToast } from "../ui";

/** Phones signed in with the Marscal app. Nothing to show until there is one. */
export function Phones() {
  const t = useT();
  const me = useMe();
  const dt = useDateTime();
  const relative = useRelative();
  const toast = useToast();
  const confirm = useConfirm();
  const { data, error, reload, setData } = useLoad(() => api.devices());
  const [removing, setRemoving] = useState<string>();

  const remove = async (device: Device) => {
    const ok = await confirm({
      title: t("phones.removeTitle", { name: device.name }),
      message: t("phones.removeBody"),
      confirmLabel: t("phones.remove"),
    });
    if (!ok) return;
    setRemoving(device.id);
    try {
      await api.removeDevice(device.id);
      setData((list) => list?.filter((d) => d.id !== device.id));
      toast(t("phones.removed"), "success");
    } catch (err) {
      toast(apiErrorText(t, err), "danger");
    } finally {
      setRemoving(undefined);
    }
  };
  const when = (iso: string) => (
    <span title={dt(iso, me.timezone).toLocaleString(DateTime.DATETIME_MED)}>{relative(iso)}</span>
  );

  if (error)
    return <ErrorNote error={error} onRetry={() => void reload()} title={t("phones.loadError")} />;
  if (!data?.length) return null;
  return (
    <>
      <div className="ak-section-head">
        <div>
          <h2>{t("phones.title")}</h2>
          <p className="muted small">{t("phones.subtitle")}</p>
        </div>
      </div>
      <div className="ak-table ca-table">
        <div className="ak-head" aria-hidden="true">
          <span>{t("phones.col.name")}</span>
          <span>{t("phones.col.notifications")}</span>
          <span>{t("apps.col.lastUsed")}</span>
          <span>{t("phones.col.added")}</span>
          <span />
        </div>
        <ul className="ak-list" aria-label={t("phones.title")}>
          {data.map((device) => (
            <li key={device.id} className={`ak-row${removing === device.id ? " deleting" : ""}`}>
              <div className="ak-name">
                <span className="icon-tile" aria-hidden="true">
                  <Icon name="smartphone" size={16} />
                </span>
                <div className="ak-name-text">
                  <span className="ak-title" title={device.name}>
                    {device.name}
                  </span>
                </div>
              </div>
              <div className="ak-cell">
                <span className="ak-cell-label">{t("phones.col.notifications")}</span>
                {t(device.notifications ? "phones.on" : "phones.off")}
              </div>
              <div className="ak-cell">
                <span className="ak-cell-label">{t("apps.col.lastUsed")}</span>
                {when(device.lastUsedAt)}
              </div>
              <div className="ak-cell">
                <span className="ak-cell-label">{t("phones.col.added")}</span>
                {when(device.createdAt)}
              </div>
              <div className="ak-actions">
                <OverflowMenu
                  label={t("apps.actionsFor", { name: device.name })}
                  items={[
                    {
                      label: t("phones.remove"),
                      icon: "logout",
                      danger: true,
                      onSelect: () => void remove(device),
                    },
                  ]}
                />
              </div>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
