'use client'

import { useState, useEffect, Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { ChevronLeft, ExternalLink, Filter, Search } from 'lucide-react'
import AgentInsightsBanner from '../components/AgentInsightsBanner'
import { useAgentPath } from '../context/AgentPathContext'
import { resolveToolLink } from '@/lib/toolLink'
import { goHubHref } from '@/lib/serviceHub'

import { priceLabel, resourceIdOf, reviewLabel, toolsFromRecs } from '@/lib/milestoneTools'
import { useStillListed } from '@/lib/useStillListed'

const CATEGORY_KEYS = ['services', 'commentaries', 'products', 'other'] as const

const barrierColors: Record<string, string> = {
  adhd: 'bg-orange-100 text-orange-700',
  autism: 'bg-blue-100 text-blue-700',
  ocd: 'bg-purple-100 text-purple-700',
  anxiety: 'bg-yellow-100 text-yellow-700',
  sensory: 'bg-green-100 text-green-700',
  'mental-health': 'bg-pink-100 text-pink-700',
}

function ToolsContent() {
  const searchParams = useSearchParams()
  const typeParam = searchParams.get('type')?.toLowerCase() || 'services'
  const [activeCategory, setActiveCategory] = useState(typeParam)
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedBarrier, setSelectedBarrier] = useState<string | null>(null)
  const { toolRecommendation } = useAgentPath()
  const pit = toolRecommendation?.pit_stop_tools || {}
  const all = CATEGORY_KEYS.flatMap(group => toolsFromRecs(pit[group]).map(tool => ({ ...tool, group })))
  const { labels, listed } = useStillListed(all, [])
  const tools = all.filter(t => listed.includes(t)).map(t => {
    // A norm belongs to a listing only when someone actually rated it for that norm.
    const label = labels[resourceIdOf(t) || '']
    return { ...t, barriers: label?.norms || [], tags: label?.tags || [], priceText: priceLabel(label ?? t) }
  })

  useEffect(() => {
    if (typeParam && (CATEGORY_KEYS as readonly string[]).includes(typeParam)) {
      setActiveCategory(typeParam)
    }
  }, [typeParam])

  const categories = CATEGORY_KEYS.filter(group => tools.some(t => t.group === group))
  const category = categories.find(group => group === activeCategory) ?? categories[0]
  const currentTools = tools.filter(t => t.group === category)
  const availableBarriers = [...new Set(currentTools.flatMap(t => t.barriers))]
  const selected = selectedBarrier && availableBarriers.includes(selectedBarrier) ? selectedBarrier : ''

  // Filter tools
  const filteredTools = currentTools.filter(tool => {
    const matchesSearch = searchQuery === '' || 
      tool.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      tool.description?.toLowerCase().includes(searchQuery.toLowerCase())
    
    const matchesBarrier = !selected || tool.barriers.includes(selected)
    
    return matchesSearch && matchesBarrier
  })

  return (
    <div className="min-h-screen p-8 surface-veil">
      <div className="max-w-6xl mx-auto mb-4">
        <AgentInsightsBanner agent="tool_recommendation" />
      </div>
      {/* Header */}
      <div className="flex items-center gap-4 mb-6">
        <Link href="/pit-stop" aria-label="Back to Pit Stop" className="p-2 border-2 border-black rounded hover:bg-gray-100">
          <ChevronLeft className="w-5 h-5" />
        </Link>
        <h1 className="text-2xl sm:text-3xl font-bold text-slate-900">Tools & Resources</h1>
      </div>

      {/* Category Tabs */}
      <div className="flex gap-2 mb-6 flex-wrap">
        {categories.map((cat) => (
          <button
            key={cat}
            onClick={() => { setActiveCategory(cat); setSelectedBarrier(null) }}
            className={`px-4 py-2 border-2 border-black rounded capitalize ${
              category === cat
                ? 'bg-gray-800 text-white font-bold' 
                : 'hover:bg-gray-100'
            }`}
          >
            {cat}
            <span className="ml-2 text-sm opacity-70">
              ({tools.filter(t => t.group === cat).length})
            </span>
          </button>
        ))}
      </div>

      {/* Search & Filters */}
      <div className="flex flex-wrap gap-4 mb-6">
        <div className="flex-1 relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search tools..."
            aria-label="Search tools"
            className="w-full border-2 border-black rounded pl-10 pr-4 py-2"
          />
        </div>
        {!!availableBarriers.length && <div className="flex min-w-0 items-center gap-2">
          <Filter className="w-5 h-5" />
          <select
            value={selected}
            onChange={(e) => setSelectedBarrier(e.target.value || null)}
            aria-label="Filter by norm"
            className="min-w-0 border-2 border-black rounded px-3 py-2"
          >
            <option value="">All norms</option>
            {availableBarriers.map(b => (
              <option key={b} value={b}>{b.toUpperCase()}</option>
            ))}
          </select>
        </div>}
      </div>

      {/* Tools Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {filteredTools.map(tool => (
          <div 
            key={tool.id}
            className="border-2 border-black rounded-lg p-4 hover:shadow-lg transition-shadow"
          >
            {/* Tool Header */}
            <div className="flex flex-wrap justify-between items-start gap-1 mb-2">
              <h3 className="font-bold text-lg" data-no-i18n="true">{tool.name}</h3>
              <span className="text-sm text-slate-700">{reviewLabel(tool)}</span>
            </div>

            {/* Description */}
            <p className="text-gray-600 text-sm mb-3" data-no-i18n="true">{tool.description}</p>

            <p className="mb-3 text-sm font-semibold text-slate-800">{tool.priceText}</p>

            {/* Barriers */}
            <div className="flex flex-wrap gap-1 mb-3">
              {tool.barriers.map((barrier: string) => (
                <span 
                  key={barrier}
                  className={`px-2 py-0.5 rounded text-xs font-medium ${barrierColors[barrier] || 'bg-gray-100'}`}
                >
                  {barrier.toUpperCase()}
                </span>
              ))}
            </div>

            {/* Tags */}
            <div className="flex flex-wrap gap-1 mb-4">
              {tool.tags.map((tag: string) => (
                <span 
                  key={tag}
                  className="px-2 py-0.5 bg-gray-100 rounded text-xs text-gray-600"
                >
                  #{tag}
                </span>
              ))}
            </div>

            {/* Action Button */}
            {(() => {
              const link = resolveToolLink(tool.url || '', tool.name)
              return (
                <a
                  href={link.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-center gap-2 w-full border-2 border-black rounded py-2 hover:bg-gray-100 font-medium"
                >
                  {link.usable ? 'Visit Resource' : 'Find on ResourceHub'}
                  <ExternalLink className="w-4 h-4" />
                </a>
              )
            })()}
          </div>
        ))}
      </div>

      {filteredTools.length === 0 && (
        <div className="text-center py-12 text-gray-500">
          {currentTools.length === 0 ? (
            /* Nothing from the agent at all — distinct from "your filters
               excluded everything", and previously masked by the mock
               catalogue that was appended to every category. */
            <>
              <p className="font-medium text-gray-700">No {activeCategory} recommended yet.</p>
              <p className="mt-1 text-sm">
                These come from ResourceHub as your agents match resources to your goals.
              </p>
              <a
                href={goHubHref('/')}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-block mt-3 text-blue-600 underline underline-offset-2 font-medium"
              >
                Browse ResourceHub →
              </a>
            </>
          ) : (
            <>
              <p>No tools found matching your search.</p>
              <button
                onClick={() => { setSearchQuery(''); setSelectedBarrier(null); }}
                className="mt-2 text-blue-600 hover:underline"
              >
                Clear filters
              </button>
            </>
          )}
        </div>
      )}

      {/* Category Description */}
      <div className="mt-8 border-2 border-black rounded-lg p-6 bg-gray-50">
        <h3 className="font-bold text-lg mb-2">About {activeCategory === '(tool x)' ? 'Communities' : activeCategory}</h3>
        <p className="text-gray-600">
          {activeCategory === 'services' && 
            "Professional services and organizations that provide support, resources, and advocacy for people navigating systemic norms."}
          {activeCategory === 'commentaries' && 
            "Articles, videos, and perspectives from people with lived experience - sharing relatable content and education."}
          {activeCategory === 'products' && 
            "Apps, tools, and physical products designed to help with productivity, focus, and daily life management."}
          {activeCategory === '(tool x)' && 
            "Online communities and forums where you can connect with others who understand your experiences."}
        </p>
      </div>
    </div>
  )
}

export default function ToolsPage() {
  return (
    <Suspense fallback={<div className="p-8">Loading tools...</div>}>
      <ToolsContent />
    </Suspense>
  )
}
