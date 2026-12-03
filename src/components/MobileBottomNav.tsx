'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useSession } from 'next-auth/react'
import { useSidebar } from '@/lib/context/SidebarContext'
import { canVisit } from '@/lib/access'

const navItems = [
  { href: '/dashboard', icon: '📊', label: 'Home' },
  { href: '/dashboard/trips', icon: '🛣️', label: 'Trips' },
  { href: '/dashboard/bills', icon: '💳', label: 'Billing' },
  { href: '/dashboard/settlements', icon: '🧾', label: 'Payouts' },
  { href: '/dashboard/reports', icon: '📈', label: 'Reports' },
]

export default function MobileBottomNav() {
  const pathname = usePathname()
  const { toggle } = useSidebar()
  const role = useSession().data?.user?.role

  return (
    <nav className="mobile-bottom-nav" id="mobile-bottom-nav">
      <div className="mobile-bottom-nav-inner">
        {navItems.filter(item => canVisit(role, item.href)).map((item) => (
          <Link
            key={item.href}
            href={item.href}
            aria-current={pathname === item.href ? 'page' : undefined}
            className={`mobile-nav-item${pathname === item.href ? ' active' : ''}`}
          >
            <span className="mobile-nav-icon">{item.icon}</span>
            <span className="mobile-nav-label">{item.label}</span>
          </Link>
        ))}
        {/* More menu triggers sidebar for full navigation */}
        <button
          onClick={toggle}
          className="mobile-nav-item"
          style={{ background: 'none', border: 'none', cursor: 'pointer' }}
        >
          <span className="mobile-nav-icon">☰</span>
          <span className="mobile-nav-label">More</span>
        </button>
      </div>
    </nav>
  )
}
