/** Field for an authenticator code. Phones offer the code from their password manager. */
export function CodeInput({ id, label, recovery }: { id: string; label: string; recovery?: boolean }) {
  return (
    <div>
      <label className="label" htmlFor={id}>{label}</label>
      <input
        id={id}
        name="code"
        required
        className="input"
        autoComplete="one-time-code"
        autoCapitalize="none"
        spellCheck={false}
        inputMode={recovery ? "text" : "numeric"}
        maxLength={20}
      />
    </div>
  );
}
