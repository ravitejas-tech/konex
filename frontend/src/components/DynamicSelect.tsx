import React, { useState, useEffect } from 'react';
import { Check, X } from 'lucide-react';

interface DynamicSelectProps {
  name: string;
  value: string;
  onChange: (e: any) => void;
  placeholder?: string;
  defaultOptions?: string[];
  storageKey: string;
  className?: string;
}

export const DynamicSelect: React.FC<DynamicSelectProps> = ({
  name,
  value,
  onChange,
  placeholder = 'Select...',
  defaultOptions = [],
  storageKey,
  className = "w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
}) => {
  const [options, setOptions] = useState<string[]>([]);
  const [isAddingNew, setIsAddingNew] = useState(false);
  const [newOptionInput, setNewOptionInput] = useState('');

  // Load custom options from localStorage + defaults
  useEffect(() => {
    try {
      const saved = localStorage.getItem(`scoutr_dyn_${storageKey}`);
      const custom: string[] = saved ? JSON.parse(saved) : [];
      const combined = Array.from(new Set([...defaultOptions, ...custom].filter(Boolean)));
      if (value && !combined.includes(value)) {
        combined.push(value);
      }
      setOptions(combined);
    } catch (e) {
      setOptions(defaultOptions);
    }
  }, [storageKey, value]);

  const handleSelectChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value;
    if (val === '__ADD_NEW__') {
      setIsAddingNew(true);
      setNewOptionInput('');
    } else {
      onChange({ target: { name, value: val } });
    }
  };

  const handleAddNewOption = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = newOptionInput.trim();
    if (!trimmed) return;

    if (!options.includes(trimmed)) {
      const updatedOptions = [...options, trimmed];
      setOptions(updatedOptions);
      try {
        const saved = localStorage.getItem(`scoutr_dyn_${storageKey}`);
        const custom: string[] = saved ? JSON.parse(saved) : [];
        if (!custom.includes(trimmed)) {
          custom.push(trimmed);
          localStorage.setItem(`scoutr_dyn_${storageKey}`, JSON.stringify(custom));
        }
      } catch (err) {
        console.error(err);
      }
    }

    onChange({ target: { name, value: trimmed } });
    setIsAddingNew(false);
    setNewOptionInput('');
  };

  if (isAddingNew) {
    return (
      <div className="flex items-center gap-1.5">
        <input
          type="text"
          autoFocus
          value={newOptionInput}
          onChange={(e) => setNewOptionInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') handleAddNewOption(e);
            if (e.key === 'Escape') setIsAddingNew(false);
          }}
          placeholder={`Type new option name...`}
          className="flex-1 rounded-md border border-primary bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
        />
        <button
          type="button"
          onClick={handleAddNewOption}
          className="p-2 bg-primary text-primary-foreground rounded-md hover:bg-primary/90 transition-colors shrink-0"
          title="Add option"
        >
          <Check size={16} />
        </button>
        <button
          type="button"
          onClick={() => setIsAddingNew(false)}
          className="p-2 bg-muted text-muted-foreground hover:text-foreground rounded-md transition-colors shrink-0"
          title="Cancel"
        >
          <X size={16} />
        </button>
      </div>
    );
  }

  return (
    <select
      name={name}
      value={value}
      onChange={handleSelectChange}
      className={className}
    >
      <option value="">{placeholder}</option>
      {options.map((opt) => (
        <option key={opt} value={opt}>
          {opt}
        </option>
      ))}
      <option value="__ADD_NEW__" className="font-semibold text-primary bg-muted">
        + Add New Option...
      </option>
    </select>
  );
};

export default DynamicSelect;
