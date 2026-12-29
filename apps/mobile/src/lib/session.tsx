import type { Me } from "@marscal/contracts";
import * as Notifications from "expo-notifications";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { type Api, createApi } from "./api";
import { type PushState, pushAllowed, serverCanPush, turnOnPush } from "./push";
import { signIn as openSignIn } from "./sign-in";
import * as storage from "./storage";

interface Session {
  /** Undefined while the phone's storage is read, null when signed out. */
  saved: storage.Saved | null | undefined;
  api: Api | null;
  me: Me | null;
  error: unknown;
  reload: () => Promise<void>;
  /** False when the person closed the browser. */
  signIn: (server: string) => Promise<boolean>;
  signOut: () => Promise<void>;
  push: PushState;
  /** False until the server says that it can send notifications to this phone. */
  canPush: boolean;
  setPush: (on: boolean) => Promise<PushState>;
}

const SessionContext = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [saved, setSaved] = useState<storage.Saved | null>();
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<unknown>();
  const [push, setPushState] = useState<PushState>("off");
  const [canPush, setCanPush] = useState(false);

  useEffect(() => {
    void storage.load().then(setSaved);
  }, []);

  /** Leaves nothing of the account on this phone. */
  const forget = useCallback(async () => {
    setSaved(null);
    setMe(null);
    setError(undefined);
    setPushState("off");
    await Promise.allSettled([
      storage.clear(),
      Notifications.unregisterForNotificationsAsync(),
      Notifications.dismissAllNotificationsAsync(),
    ]);
  }, []);

  const server = saved?.server;
  const token = saved?.token;
  const api = useMemo(
    () => (server && token ? createApi(server, token, () => void forget()) : null),
    [server, token, forget],
  );

  const reload = useCallback(async () => {
    if (!api) return;
    try {
      setMe(await api.me());
      setError(undefined);
    } catch (err) {
      setError(err);
    }
  }, [api]);
  useEffect(() => void reload(), [reload]);

  useEffect(() => {
    if (!api) return setCanPush(false);
    void serverCanPush(api).then(setCanPush, () => setCanPush(false));
  }, [api]);

  // The address of a phone can change, so it is sent again at each start.
  const wanted = saved?.push;
  useEffect(() => {
    if (!api || !wanted || !canPush) return;
    void turnOnPush(api, false).then(setPushState, () => setPushState("unavailable"));
  }, [api, wanted, canPush]);

  const signIn = useCallback(async (address: string) => {
    const key = await openSignIn(address);
    if (!key) return false;
    // Somebody who allowed notifications before does not have to do it again.
    const next = { server: address, token: key, push: (await pushAllowed()).granted };
    await storage.save(next);
    setSaved(next);
    return true;
  }, []);

  const signOut = useCallback(async () => {
    // Without a connection the phone still forgets the account; the server ends it in a month,
    // and the person can end it in the browser.
    await api?.logout().catch(() => undefined);
    await forget();
  }, [api, forget]);

  const setPush = useCallback(
    async (on: boolean) => {
      if (!api || !saved) return "off";
      const state = on ? await turnOnPush(api, true) : "off";
      if (!on) await api.setPush(null);
      const next = { ...saved, push: state === "on" };
      await storage.save(next);
      setSaved(next);
      setPushState(state);
      return state;
    },
    [api, saved],
  );

  const value = useMemo(
    () => ({ saved, api, me, error, reload, signIn, signOut, push, canPush, setPush }),
    [saved, api, me, error, reload, signIn, signOut, push, canPush, setPush],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error("useSession outside SessionProvider");
  return session;
}

/** On the screens behind the sign in. */
export function useAccount() {
  const { api, me, saved } = useSession();
  if (!api || !me || !saved) throw new Error("useAccount without an account");
  return { api, me, server: saved.server };
}
