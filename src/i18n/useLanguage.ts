import { useContext, useCallback, useSyncExternalStore } from 'react';
import { LanguageContext } from '../providers/LanguageProvider';
import { i18nStore, type I18nState } from './store';
import type { Language } from './types';

// The server render has no translations; the first client render must match it, then React switches to the live store.
const SERVER_STATE: I18nState = { language: 'es', translations: null, isLoaded: false };
const subscribe = (onChange: () => void) => i18nStore.subscribe(onChange);
const getState = () => i18nStore.getState();
const getServerState = () => SERVER_STATE;

export const useLanguage = () => {
  const context = useContext(LanguageContext);
  // useSyncExternalStore reads the store at render time, so a component never misses a language that finished loading before it subscribed.
  const storeState = useSyncExternalStore(subscribe, getState, getServerState);

  const t = useCallback((path: string): string => {
    let value: unknown = storeState.translations;
    if (!value) return path;
    for (const key of path.split('.')) {
      if (value && typeof value === 'object' && key in value) {
        value = (value as Record<string, unknown>)[key];
      } else {
        return path;
      }
    }
    return typeof value === 'string' ? value : path;
  }, [storeState.translations]);

  const setLanguage = useCallback((lang: Language) => i18nStore.setLanguage(lang), []);

  if (context) return context;
  return { language: storeState.language, setLanguage, t, isLoaded: storeState.isLoaded };
};
