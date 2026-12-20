import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, Clock, Compass, Download, Film, MessageSquare, Tv, Users } from 'lucide-react';

const SECTION_META = {
  discover: {
    title: 'Discover & Semantic Search',
    phase: 'Phase 2 & Phase 5',
    description:
      'Explore personalized movie recommendations, genre filters, and natural-language transcript search once media indexing and the Python AI service are connected.',
    icon: Compass,
  },
  library: {
    title: 'Personal Media Library',
    phase: 'Phase 2',
    description:
      'Select local folders on Windows, import personal videos (MP4, MKV, AVI, MOV, WebM), extract FFprobe metadata, generate thumbnails, and stream from laptop to phone.',
    icon: Film,
  },
  rooms: {
    title: 'Watch Party Rooms',
    phase: 'Phase 3 & Phase 4',
    description:
      'Host private or public watch parties with server-authoritative Socket.IO playback sync, drift correction, emoji reactions, and WebRTC voice channels.',
    icon: Tv,
  },
  friends: {
    title: 'Friends & Activity',
    phase: 'Phase 3',
    description:
      'Search users, send friend requests, see who is online, and share watch history within your privacy preferences.',
    icon: Users,
  },
  messages: {
    title: 'Real-Time Messaging',
    phase: 'Phase 3',
    description:
      'One-to-one chats, group conversations, watch room chat, reactions, replies, read receipts, and typing indicators backed by PostgreSQL & Socket.IO.',
    icon: MessageSquare,
  },
  history: {
    title: 'Watch History',
    phase: 'Phase 2',
    description:
      'Resume playback automatically across devices from your saved position and review recently watched personal media.',
    icon: Clock,
  },
  downloads: {
    title: 'Downloads & Offline Cache',
    phase: 'Phase 2 & Phase 4',
    description:
      'Manage offline-ready media transfers and locally cached subtitles across paired devices.',
    icon: Download,
  },
} as const;

export function SectionPlaceholderPage({ section }: { section: keyof typeof SECTION_META }) {
  const [searchParams] = useSearchParams();
  const query = searchParams.get('q');
  const meta = SECTION_META[section];
  const Icon = meta.icon;

  return (
    <div className="mx-auto max-w-4xl p-4 md:p-8">
      <div className="ff-glass rounded-3xl p-8">
        <div className="inline-flex items-center gap-2 rounded-full bg-[#8B5CF6]/15 px-3 py-1 text-xs font-semibold text-[#A855F7]">
          <span>Scheduled for {meta.phase}</span>
        </div>

        <div className="mt-5 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#1C2033] text-[#EC4899]">
          <Icon className="h-6 w-6" />
        </div>

        <h1 className="mt-4 font-display text-2xl font-bold text-[#F8FAFC]">{meta.title}</h1>
        {query && (
          <p className="mt-2 text-xs font-medium text-[#A855F7]">
            Pending search query: “{query}”
          </p>
        )}
        <p className="mt-2.5 max-w-2xl text-sm leading-relaxed text-[#94A3B8]">
          {meta.description}
        </p>

        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            to="/"
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] px-4 py-2.5 text-sm font-semibold text-white"
          >
            <span>Return Home</span>
            <ArrowRight className="h-4 w-4" />
          </Link>
          <Link
            to="/settings"
            className="rounded-xl bg-[#1C2033] px-4 py-2.5 text-sm font-semibold text-[#F8FAFC] ring-1 ring-white/10"
          >
            Check Account & Devices
          </Link>
        </div>
      </div>
    </div>
  );
}
