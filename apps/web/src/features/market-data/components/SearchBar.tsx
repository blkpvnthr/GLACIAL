/**
 * Catalog search box (M7.5, directive §5D). A controlled `.md-search` input that filters the
 * asset CATALOG (every tradable asset, not just the configured/active universe). The PAGE owns
 * debouncing (`useDebouncedValue`, 300 ms) before it hits the backend — this component only
 * reflects the raw keystrokes so typing stays responsive.
 */
import { Search, X } from 'lucide-react'

export interface SearchBarProps {
  value: string
  onChange: (value: string) => void
  placeholder?: string
}

export function SearchBar({ value, onChange, placeholder = 'Search all assets…' }: SearchBarProps) {
  return (
    <div className="md-search">
      <Search size={14} aria-hidden />
      <input
        type="text"
        className="cengine-input"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label="Search securities catalog"
        autoComplete="off"
        spellCheck={false}
      />
      {value && (
        <button
          type="button"
          className="md-x"
          onClick={() => onChange('')}
          aria-label="Clear search"
          style={{ position: 'absolute', right: 4, top: '50%', transform: 'translateY(-50%)' }}
        >
          <X size={14} />
        </button>
      )}
    </div>
  )
}
