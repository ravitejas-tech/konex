import { Compass } from 'lucide-react'
import { ButtonLink, EmptyState } from '../components/ui'

export default function NotFound() {
  return (
    <div className="mx-auto w-full max-w-2xl pt-6 md:pt-16">
      <EmptyState
        icon={Compass}
        tone="pistachio"
        title="Page not found"
        body="That page doesn't exist or has moved."
        action={<ButtonLink to="/overview">Back to Overview</ButtonLink>}
      />
    </div>
  )
}
