import { File as FileIcon, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatSize } from '@/lib/format';

export function ChosenFile({ file, onRemove }: { file: File; onRemove: () => void }) {
  return (
    <div className="flex items-center gap-3 rounded-lg bg-secondary px-4 py-3">
      <FileIcon aria-hidden className="size-5 shrink-0 text-muted-foreground" />
      <p className="min-w-0 flex-1">
        <span className="block truncate font-medium">{file.name}</span>
        <span className="block text-sm text-muted-foreground">{formatSize(file.size)}</span>
      </p>
      <Button variant="ghost" size="icon" onClick={onRemove} aria-label={`Remove ${file.name}`}>
        <X />
      </Button>
    </div>
  );
}
