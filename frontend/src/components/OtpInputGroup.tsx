import React, { useRef } from 'react';

interface OtpInputGroupProps {
  value: string;
  onChange: (val: string) => void;
  disabled?: boolean;
}

export const OtpInputGroup: React.FC<OtpInputGroupProps> = ({ value, onChange, disabled }) => {
  const inputsRef = useRef<Array<HTMLInputElement | null>>([]);
  const digits = Array.from({ length: 6 }, (_, i) => value[i] || '');

  const setDigit = (index: number, char: string) => {
    const arr = digits.slice();
    arr[index] = char;
    onChange(arr.join(''));
  };

  const handleChange = (index: number, e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value.replace(/\D/g, '');
    if (!raw) {
      setDigit(index, '');
      return;
    }
    if (raw.length > 1) {
      const pasted = raw.slice(0, 6);
      onChange(pasted);
      const nextIdx = Math.min(5, pasted.length - 1);
      inputsRef.current[nextIdx]?.focus();
      return;
    }
    setDigit(index, raw);
    if (index < 5) {
      inputsRef.current[index + 1]?.focus();
    }
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      if (digits[index]) {
        setDigit(index, '');
      } else if (index > 0) {
        setDigit(index - 1, '');
        inputsRef.current[index - 1]?.focus();
      }
      e.preventDefault();
    } else if (e.key === 'ArrowLeft' && index > 0) {
      inputsRef.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < 5) {
      inputsRef.current[index + 1]?.focus();
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (pasted) {
      onChange(pasted);
      const focusIdx = Math.min(5, pasted.length - 1);
      inputsRef.current[focusIdx]?.focus();
    }
  };

  return (
    <div className="flex items-center justify-center gap-2.5 sm:gap-3">
      {digits.map((digit, index) => (
        <input
          key={index}
          ref={(el) => {
            inputsRef.current[index] = el;
          }}
          type="text"
          inputMode="numeric"
          autoComplete={index === 0 ? 'one-time-code' : 'off'}
          maxLength={6}
          disabled={disabled}
          value={digit}
          onChange={(e) => handleChange(index, e)}
          onKeyDown={(e) => handleKeyDown(index, e)}
          onPaste={handlePaste}
          aria-label={`OTP digit ${index + 1}`}
          className="h-12 w-11 sm:h-14 sm:w-12 rounded-xl border border-blue-200 bg-white text-center font-mono text-xl font-bold text-slate-900 transition-all focus:border-apricot-400 focus:outline-none focus:ring-2 focus:ring-apricot-400/35 disabled:opacity-50 dark:border-blue-800/80 dark:bg-navy-950 dark:text-white dark:focus:border-apricot-300"
        />
      ))}
    </div>
  );
};
