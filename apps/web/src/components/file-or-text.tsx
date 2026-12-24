import type { ReactNode } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

export type Mode = 'file' | 'text';

interface FileOrTextProps {
  mode: Mode;
  onMode: (mode: Mode) => void;
  file: ReactNode;
  text: ReactNode;
}

/** What was chosen or typed in one tab is still there after a look at the other. */
export function FileOrText({ mode, onMode, file, text }: FileOrTextProps) {
  return (
    <Tabs
      value={mode}
      onValueChange={(value) => {
        onMode(value === 'text' ? 'text' : 'file');
      }}
    >
      <TabsList className="grid w-full grid-cols-2">
        <TabsTrigger value="file">File</TabsTrigger>
        <TabsTrigger value="text">Text</TabsTrigger>
      </TabsList>
      <TabsContent value="file" className="mt-5">
        {file}
      </TabsContent>
      <TabsContent value="text" className="mt-5">
        {text}
      </TabsContent>
    </Tabs>
  );
}
