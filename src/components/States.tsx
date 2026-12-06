export function Loading() {
  return <div className="flex justify-center p-10" role="status" aria-label="Cargando"><div className="size-8 animate-spin rounded-full border-4 border-brand-100 border-t-brand-600" /></div>
}
export function ErrorBox({ message }: { message: string }) {
  return <p role="alert" className="m-4 rounded-xl bg-bad/10 p-4 text-sm font-medium text-bad">{message}</p>
}
