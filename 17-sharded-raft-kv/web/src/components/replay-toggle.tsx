import { PillButtons } from "./pill-buttons";

export function ReplayToggle({ label, options, second, onChange }: {
  label: string;
  options: [string, string];
  second: boolean;
  onChange: (second: boolean) => void;
}) {
  return (
    <div className="replay-toggle" role="group" aria-label={label}>
      <PillButtons
        items={[["first", options[0]], ["second", options[1]]]}
        value={second ? "second" : "first"}
        onSelect={choice => onChange(choice === "second")}
      />
    </div>
  );
}
