import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';

type Toast = { id: number; msg: string; type: 'success' | 'error' | 'info' };
let push: ((t: Omit<Toast, 'id'>) => void) | null = null;

export function toast(msg: string, type: Toast['type'] = 'info') {
  push?.({ msg, type });
}

export function ToastHost() {
  const [items, setItems] = useState<Toast[]>([]);
  useEffect(() => {
    push = (t) => {
      const id = Date.now() + Math.random();
      setItems((p) => [...p, { ...t, id }]);
      setTimeout(() => setItems((p) => p.filter((x) => x.id !== id)), 4000);
    };
    return () => { push = null; };
  }, []);

  const tones = { success: 'border-emerald-500/40 text-emerald-200', error: 'border-red-500/40 text-red-200', info: 'border-brand-500/40 text-brand-200' };
  return (
    <div className="fixed bottom-4 right-4 z-[60] space-y-2">
      <AnimatePresence>
        {items.map((t) => (
          <motion.div
            key={t.id}
            initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 40 }}
            className={`glass-strong border ${tones[t.type]} px-4 py-3 text-sm font-medium rounded-xl shadow-2xl max-w-sm`}
          >
            {t.msg}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
