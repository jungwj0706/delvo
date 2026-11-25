import { Pipette } from 'lucide-react';
import { defaultColor, hexColor } from './model';

export function ColorField({ label, value, onChange, pickerLabel, stacked = false }: {
  label: string; value: string; onChange: (value: string) => void; pickerLabel?: string; stacked?: boolean;
}) {
  const color = hexColor(value) ? value.trim() : defaultColor;
  return <div className={`color-field ${stacked ? 'color-field-stacked' : ''}`}>
    <label className="field color-text"><span>{label}</span>
      <input spellCheck={false} value={value} maxLength={32} onChange={event => onChange(event.target.value)} placeholder="#5278FF" />
    </label>
    <label className={`color-picker ${pickerLabel ? 'button' : ''}`} style={pickerLabel ? undefined : { background: color }}>
      {pickerLabel && <><Pipette size={14} /> {pickerLabel}</>}
      <input type="color" aria-label={`${label} 색상 선택`} value={color} onChange={event => onChange(event.target.value.toUpperCase())} />
    </label>
  </div>;
}
