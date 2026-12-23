export default function ReadOnlyNote({ children }: { children?: React.ReactNode }) {
  return (
    <p className="text-sm text-white mt-2 italic select-none">
      {children}
    </p>
  );
}
