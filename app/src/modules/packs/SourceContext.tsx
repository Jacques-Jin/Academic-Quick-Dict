import { createContext, useContext, type ReactNode } from 'react';
import { createDictionarySource } from './httpSource';
import type { DictionarySource } from './source';

const defaultSource = createDictionarySource();

const DictionarySourceContext = createContext<DictionarySource>(defaultSource);

export function DictionarySourceProvider({
  source,
  children,
}: {
  source: DictionarySource;
  children: ReactNode;
}) {
  return <DictionarySourceContext.Provider value={source}>{children}</DictionarySourceContext.Provider>;
}

export function useDictionarySource(): DictionarySource {
  return useContext(DictionarySourceContext);
}
