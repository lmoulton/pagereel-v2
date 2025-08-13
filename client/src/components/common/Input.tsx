import React, { InputHTMLAttributes, forwardRef } from 'react';
import './Input.css';

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  helpText?: string;
  error?: string;
}

const Input = forwardRef<HTMLInputElement, InputProps>(({
  label,
  helpText,
  error,
  className = '',
  ...props
}, ref) => {
  const inputClass = [
    'input',
    error ? 'input--error' : '',
    className,
  ].filter(Boolean).join(' ');

  return (
    <div className="form-group">
      {label && (
        <label htmlFor={props.id} className="input-label">
          {label}
        </label>
      )}
      <input
        ref={ref}
        className={inputClass}
        {...props}
      />
      {helpText && !error && (
        <p className="help-text">{helpText}</p>
      )}
      {error && (
        <p className="error-text">{error}</p>
      )}
    </div>
  );
});

Input.displayName = 'Input';

export default Input;