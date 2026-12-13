import {
  Building2,
  Camera,
  Church,
  Coffee,
  Compass,
  Eye,
  Flame,
  HeartHandshake,
  Landmark,
  Moon,
  MoonStar,
  Music,
  Palette,
  ShoppingBag,
  Sparkles,
  Store,
  Sun,
  Sunrise,
  Sunset,
  Ticket,
  Trees,
  Utensils,
  type LucideIcon,
} from 'lucide-react';
import type { MenuItemKind } from '../../lib/places-api';
import type { TimeOfDay } from '../../lib/plans-api';
import type { InterestTag } from '../../lib/profile-api';

interface CategoryVisual {
  icon: LucideIcon;
  badgeClass: string;
  accentBar: string;
}

const DEFAULT_CATEGORY_VISUAL: CategoryVisual = {
  icon: Compass,
  badgeClass: 'bg-[#E6F4F1] text-[#095244] ring-[#0D6E5B]/20',
  accentBar: 'bg-[#0D6E5B]',
};

const CATEGORY_VISUALS: Record<string, CategoryVisual> = {
  museum: {
    icon: Landmark,
    badgeClass: 'bg-amber-50 text-amber-900 ring-amber-200/80',
    accentBar: 'bg-amber-500',
  },
  landmark: {
    icon: Building2,
    badgeClass: 'bg-[#E6F4F1] text-[#095244] ring-[#0D6E5B]/25',
    accentBar: 'bg-[#0D6E5B]',
  },
  religious_site: {
    icon: Church,
    badgeClass: 'bg-yellow-50 text-yellow-900 ring-yellow-200/80',
    accentBar: 'bg-yellow-500',
  },
  park_nature: {
    icon: Trees,
    badgeClass: 'bg-emerald-50 text-emerald-900 ring-emerald-200/80',
    accentBar: 'bg-emerald-600',
  },
  entertainment: {
    icon: Sparkles,
    badgeClass: 'bg-violet-50 text-violet-900 ring-violet-200/80',
    accentBar: 'bg-violet-500',
  },
  art_culture: {
    icon: Palette,
    badgeClass: 'bg-rose-50 text-rose-900 ring-rose-200/80',
    accentBar: 'bg-rose-500',
  },
  shopping_mall: {
    icon: ShoppingBag,
    badgeClass: 'bg-sky-50 text-sky-900 ring-sky-200/80',
    accentBar: 'bg-sky-600',
  },
  market: {
    icon: Store,
    badgeClass: 'bg-orange-50 text-orange-900 ring-orange-200/80',
    accentBar: 'bg-orange-500',
  },
  street_food: {
    icon: Flame,
    badgeClass: 'bg-orange-50 text-orange-900 ring-orange-200/80',
    accentBar: 'bg-orange-500',
  },
  restaurant: {
    icon: Utensils,
    badgeClass: 'bg-red-50 text-red-900 ring-red-200/80',
    accentBar: 'bg-red-500',
  },
  cafe: {
    icon: Coffee,
    badgeClass: 'bg-amber-50 text-amber-950 ring-amber-300/80',
    accentBar: 'bg-amber-600',
  },
  nightlife: {
    icon: Moon,
    badgeClass: 'bg-indigo-50 text-indigo-900 ring-indigo-200/80',
    accentBar: 'bg-indigo-600',
  },
};

export function getCategoryVisual(category: string): CategoryVisual {
  return CATEGORY_VISUALS[category] ?? DEFAULT_CATEGORY_VISUAL;
}

export function CategoryBadge({ category, label }: { category: string; label: string }) {
  const { icon: Icon, badgeClass } = getCategoryVisual(category);
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${badgeClass}`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

export const INTEREST_ICONS: Record<InterestTag, LucideIcon> = {
  history: Landmark,
  culture: Compass,
  art: Palette,
  architecture: Building2,
  religion: Church,
  nature: Trees,
  photography: Camera,
  food: Utensils,
  street_food: Flame,
  cafe: Coffee,
  nightlife: Moon,
  shopping: ShoppingBag,
  entertainment: Sparkles,
  local_life: Store,
  family: HeartHandshake,
  music: Music,
  view: Eye,
};

export function getMenuKindVisual(kind: MenuItemKind): {
  icon: LucideIcon;
  badgeClass: string;
} {
  switch (kind) {
    case 'ticket':
      return {
        icon: Ticket,
        badgeClass: 'bg-amber-50 text-amber-900 ring-amber-200',
      };
    case 'food':
      return {
        icon: Utensils,
        badgeClass: 'bg-orange-50 text-orange-900 ring-orange-200',
      };
    case 'drink':
      return {
        icon: Coffee,
        badgeClass: 'bg-sky-50 text-sky-900 ring-sky-200',
      };
    case 'service':
      return {
        icon: Sparkles,
        badgeClass: 'bg-violet-50 text-violet-900 ring-violet-200',
      };
  }
}

export function TimeOfDayIcon({
  timeOfDay,
  className = 'h-4 w-4',
}: {
  timeOfDay: TimeOfDay;
  className?: string;
}) {
  switch (timeOfDay) {
    case 'morning':
      return <Sunrise className={className} aria-hidden="true" />;
    case 'midday':
      return <Sun className={className} aria-hidden="true" />;
    case 'afternoon':
      return <Sunset className={className} aria-hidden="true" />;
    case 'evening':
      return <Moon className={className} aria-hidden="true" />;
    case 'night':
      return <MoonStar className={className} aria-hidden="true" />;
  }
}
