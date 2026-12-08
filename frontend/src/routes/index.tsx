import { createFileRoute } from '@tanstack/react-router'
import { HomePage } from '../features/homepage/HomePage'

export const Route = createFileRoute('/')({
  component: HomePage,
})
