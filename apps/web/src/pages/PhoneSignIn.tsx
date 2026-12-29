import type { DeviceCodeRequest } from "@marscal/contracts";
import { useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "react-router";
import { api } from "../api";
import { Icon } from "../components/icons";
import { Alert, Avatar, Button, ErrorNote, useAction, Wordmark } from "../components/ui";
import { useT } from "../i18n";
import { useMe, useSession } from "../session";
import "./connect.css";

function readRequest(search: string): DeviceCodeRequest | null {
  const params = new URLSearchParams(search);
  const challenge = params.get("challenge");
  const state = params.get("state");
  const name = params.get("name")?.trim().slice(0, 60);
  return challenge && state && name ? { challenge, state, name } : null;
}

/** /app/phone: opened by the Marscal app in the phone's browser, to use the account there. */
export function PhoneSignInPage() {
  const t = useT();
  const me = useMe();
  const { refresh } = useSession();
  const { search } = useLocation();
  const request = useMemo(() => readRequest(search), [search]);
  const [openUrl, setOpenUrl] = useState<string>();
  const action = useAction();

  useEffect(() => {
    const before = document.title;
    document.title = `${t("phone.title")} · Marscal`;
    return () => {
      document.title = before;
    };
  }, [t]);

  const allow = async () => {
    if (!request) return;
    const code = await action.run(() => api.deviceCode(request));
    if (!code) return;
    // The app closes this page. If the browser asks first, the button below stays.
    setOpenUrl(code.url);
    window.location.assign(code.url);
  };
  const switchAccount = () =>
    action.run(async () => {
      await api.logout();
      await refresh();
    });

  return (
    <main className="connect">
      <div className="connect-brand">
        <Wordmark size={24} />
      </div>
      <div className="connect-card">
        {!request ? (
          <>
            <h1>{t("phone.failed")}</h1>
            <p className="connect-note">{t("phone.failedHint")}</p>
          </>
        ) : me.security.enrollmentRequired ? (
          <>
            <h1>{t("phone.title")}</h1>
            <Alert
              tone="warning"
              action={
                <Link className="btn sm" to="/app/security">
                  {t("connect.openSecurity")}
                </Link>
              }
            >
              {t("phone.needsTwoFactor")}
            </Alert>
          </>
        ) : openUrl ? (
          <div className="connect-ending" role="status">
            <span className="connect-mark done" aria-hidden="true">
              <Icon name="check" size={22} />
            </span>
            <h1>{t("phone.done")}</h1>
            <p>{t("phone.doneHint")}</p>
            <a className="btn" href={openUrl}>
              {t("phone.open")}
            </a>
          </div>
        ) : (
          <>
            <header className="connect-head">
              <h1>{t("phone.heading")}</h1>
              <p>
                <span className="connect-host">
                  <Icon name="smartphone" size={14} />
                  {request.name}
                </span>
              </p>
            </header>
            <div className="connect-account">
              <Avatar name={me.name} image={me.image} />
              <div className="connect-account-text">
                <span className="strong">{me.name}</span>
                <span className="muted small">{me.email}</span>
              </div>
              {/* A company sign in would only bring the same person back. */}
              {me.authMethod === "email" && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={action.busy}
                  onClick={() => void switchAccount()}
                >
                  {t("connect.switch")}
                </Button>
              )}
            </div>
            <p className="connect-note">{t("phone.note")}</p>
            <ErrorNote error={action.error} />
            <Button variant="primary" size="lg" loading={action.busy} onClick={() => void allow()}>
              {t("phone.allow")}
            </Button>
          </>
        )}
      </div>
    </main>
  );
}
