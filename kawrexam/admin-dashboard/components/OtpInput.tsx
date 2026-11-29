'use client';

import { useRef } from 'react';

/** Six digit boxes: types forward, Backspace goes back, paste fills all, and the first box lets phones suggest the code. */
export function OtpInput({ value, onChange, onComplete, disabled }: {
  value: string; onChange: (v: string) => void; onComplete?: (v: string) => void; disabled?: boolean;
}) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const digits = Array.from({ length: 6 }, (_, i) => value[i] ?? '');

  function commit(next: string, focusAt: number) {
    const clean = next.replace(/\D/g, '').slice(0, 6);
    onChange(clean);
    refs.current[Math.min(focusAt, 5)]?.focus();
    if (clean.length === 6) onComplete?.(clean);
  }

  return (
    <div className="otp" role="group" aria-label="Kode 6 angka">
      {digits.map((d, i) => (
        <input
          key={i}
          ref={(el) => { refs.current[i] = el; }}
          className="otp-box"
          inputMode="numeric"
          autoComplete={i === 0 ? 'one-time-code' : 'off'}
          maxLength={1}
          disabled={disabled}
          aria-label={`Angka ${i + 1} dari 6`}
          value={d}
          onFocus={(e) => e.target.select()}
          onChange={(e) => {
            const ch = e.target.value.replace(/\D/g, '').slice(-1);
            commit(value.slice(0, i) + ch + value.slice(i + 1), i + 1);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Backspace' && !d && i > 0) { e.preventDefault(); commit(value.slice(0, i - 1) + value.slice(i), i - 1); }
            if (e.key === 'ArrowLeft' && i > 0) refs.current[i - 1]?.focus();
            if (e.key === 'ArrowRight' && i < 5) refs.current[i + 1]?.focus();
          }}
          onPaste={(e) => { e.preventDefault(); commit(e.clipboardData.getData('text'), 6); }}
        />
      ))}
    </div>
  );
}
