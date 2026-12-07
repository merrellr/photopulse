import { createContext, useContext, useSyncExternalStore } from 'react';
import type { PhotoPulseEngine } from '../core/engine';

export const EngineContext = createContext<PhotoPulseEngine | null>(null);

export function useEngine() {
  const engine = useContext(EngineContext);
  if (!engine) throw new Error('EngineContext missing');
  const state = useSyncExternalStore(engine.subscribe, engine.getSnapshot);
  return { engine, state };
}
