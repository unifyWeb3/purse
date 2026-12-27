/** The line under a field. An error must be fixed; a warning is only worth a look. */
export function FieldMessage({ id, error, warning }: { id: string; error?: string; warning?: string }) {
  if (error) return <span id={id} className="err">{error}</span>;
  return warning ? <span id={id} className="caution">Check: {warning}</span> : null;
}
