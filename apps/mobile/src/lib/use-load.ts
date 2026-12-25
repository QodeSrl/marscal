import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";

/**
 * Loads when the screen opens, comes back or the app returns to the front. What is on screen stays
 * there meanwhile, and after an error.
 */
export function useLoad<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<unknown>();
  const [refreshing, setRefreshing] = useState(false);
  const turn = useRef(0);

  const run = useCallback(async () => {
    const mine = ++turn.current;
    try {
      const next = await load();
      if (mine !== turn.current) return;
      setData(next);
      setError(undefined);
    } catch (err) {
      if (mine === turn.current) setError(err);
    }
  }, [load]);

  useFocusEffect(
    useCallback(() => {
      void run();
    }, [run]),
  );
  useEffect(() => {
    const events = AppState.addEventListener("change", (state) => {
      if (state === "active") void run();
    });
    return () => events.remove();
  }, [run]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    await run();
    setRefreshing(false);
  }, [run]);

  return { data, setData, error, refreshing, refresh, reload: run };
}
