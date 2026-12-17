import { HomeListSkeleton } from '@/components/ui/Skeleton'
import Navbar from '@/components/layout/Navbar'
import Footer from '@/components/layout/Footer'

export default function Loading() {
  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <Navbar />
      
      <main id="main-content" className="flex-1" role="main">
        <div className="hub-shell space-y-6 py-8">
          <div className="h-44 rounded-2xl bg-indigo-50" aria-hidden="true" />
          <HomeListSkeleton />
        </div>
      </main>

      <Footer />
    </div>
  )
}