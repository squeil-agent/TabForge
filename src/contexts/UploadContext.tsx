import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

// Upload progress lives in memory only; nothing is restored after a refresh (by design).
interface UploadState {
  isUploading: boolean;
  status: string;
  progress: number;
  fileName: string | null;
}

interface UploadApi extends UploadState {
  begin: (fileName: string) => void;
  update: (status: string, progress?: number) => void;
  end: () => void;
  /** Ask before leaving while an upload runs. Returns true when navigation may proceed. */
  confirmLeave: () => boolean;
}

const UploadContext = createContext<UploadApi | null>(null);

const IDLE: UploadState = { isUploading: false, status: '', progress: 0, fileName: null };

export function UploadProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<UploadState>(IDLE);

  const begin = useCallback((fileName: string) => setState({ isUploading: true, status: 'Starting…', progress: 0, fileName }), []);
  const update = useCallback(
    (status: string, progress?: number) => setState((s) => ({ ...s, status, progress: progress ?? s.progress })),
    [],
  );
  const end = useCallback(() => setState(IDLE), []);
  const confirmLeave = useCallback(
    () => !state.isUploading || window.confirm('An upload is still being analysed. Leaving now cancels it. Leave anyway?'),
    [state.isUploading],
  );

  // Browser-level guard (refresh, close tab).
  useEffect(() => {
    if (!state.isUploading) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [state.isUploading]);

  const value = useMemo(() => ({ ...state, begin, update, end, confirmLeave }), [state, begin, update, end, confirmLeave]);
  return <UploadContext.Provider value={value}>{children}</UploadContext.Provider>;
}

export function useUpload(): UploadApi {
  const ctx = useContext(UploadContext);
  if (!ctx) throw new Error('useUpload must be used inside UploadProvider');
  return ctx;
}
