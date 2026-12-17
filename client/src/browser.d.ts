// Parts of the browser that the type definitions of TypeScript 4.1 do not describe yet.
interface File { readonly webkitRelativePath: string }
interface FileSystemEntry { readonly isFile: boolean; readonly isDirectory: boolean; readonly name: string }
interface FileSystemFileEntry extends FileSystemEntry { file(ok: (f: File) => void, fail?: (e: Error) => void): void }
interface FileSystemDirectoryEntry extends FileSystemEntry {
  createReader(): { readEntries(ok: (entries: FileSystemEntry[]) => void, fail?: (e: Error) => void): void };
}
declare namespace Intl {
  interface DateTimeFormatOptions { dateStyle?: 'full' | 'long' | 'medium' | 'short'; timeStyle?: 'full' | 'long' | 'medium' | 'short' }
}
