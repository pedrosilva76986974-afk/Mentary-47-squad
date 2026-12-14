import { saebName, useSaebLevels } from "../utils/saeb.js";

export function SaebFilter({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const levels = useSaebLevels(undefined, undefined, true);
  return (
    <select value={value} onChange={(event) => onChange(event.currentTarget.value)}>
      <option value="">Todos</option>
      {levels.map((level) => (
        <option key={level.id} value={level.id}>
          {saebName(level.id)}
        </option>
      ))}
    </select>
  );
}
