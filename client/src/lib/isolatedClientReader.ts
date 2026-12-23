import { createContext, useContext } from "react";

/**
 * Read source for the Client Folder's read-only panels. Null means live data.
 * When a reader is provided, panels must use it and never fall back to live APIs.
 */
export type IsolatedClientReader = (path: string) => Promise<any>;
export const IsolatedClientReaderContext = createContext<IsolatedClientReader | null>(null);
export const useIsolatedClientReader = () => useContext(IsolatedClientReaderContext);
