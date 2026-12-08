import { Link } from 'react-router-dom'
import { Compass } from 'lucide-react'

export default function NotFound() {
  return (
    <div className="flex flex-col items-center justify-center text-center py-24">
      <Compass size={40} className="text-primary mb-4" />
      <h1 className="text-2xl font-bold">Page not found</h1>
      <p className="text-sm text-muted-foreground mt-1 mb-6">That page doesn't exist, or you don't have access to it.</p>
      <Link to="/dashboard" className="button-primary px-4 py-2 text-sm rounded-lg">Back to dashboard</Link>
    </div>
  )
}
