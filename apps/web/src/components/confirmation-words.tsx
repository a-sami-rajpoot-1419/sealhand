export function ConfirmationWords({ words }: { words: readonly string[] }) {
  return (
    <ol className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-3">
      {words.map((word, i) => (
        <li key={`${i}-${word}`} className="flex items-baseline gap-2 text-lg font-semibold">
          <span className="text-sm font-normal text-muted-foreground">{i + 1}</span>
          {word}
        </li>
      ))}
    </ol>
  );
}
