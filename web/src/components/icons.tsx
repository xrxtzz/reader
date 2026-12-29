import type { LucideIcon } from 'lucide-react';
import {
  Activity,
  AlertTriangle,
  Archive,
  Bell,
  BookOpen,
  Bookmark,
  Boxes,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Clock3,
  Database,
  Download,
  FileText,
  FolderTree,
  HardDrive,
  Home,
  Info,
  LayoutDashboard,
  Library,
  List,
  Menu,
  MoreHorizontal,
  Play,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Tag,
  UploadCloud,
  UserCircle,
  Users,
  X,
} from 'lucide-react';

export type ReaderIconName =
  | 'activity'
  | 'alert'
  | 'archive'
  | 'bell'
  | 'book'
  | 'bookmark'
  | 'boxes'
  | 'check'
  | 'chevron-left'
  | 'chevron-right'
  | 'clock'
  | 'database'
  | 'download'
  | 'file'
  | 'folder-tree'
  | 'hard-drive'
  | 'help'
  | 'home'
  | 'info'
  | 'layout'
  | 'library'
  | 'list'
  | 'menu'
  | 'more'
  | 'play'
  | 'refresh'
  | 'search'
  | 'settings'
  | 'shield'
  | 'sliders'
  | 'tag'
  | 'upload'
  | 'user'
  | 'users'
  | 'x';

const icons: Record<ReaderIconName, LucideIcon> = {
  activity: Activity,
  alert: AlertTriangle,
  archive: Archive,
  bell: Bell,
  book: BookOpen,
  bookmark: Bookmark,
  boxes: Boxes,
  check: CheckCircle2,
  'chevron-left': ChevronLeft,
  'chevron-right': ChevronRight,
  clock: Clock3,
  database: Database,
  download: Download,
  file: FileText,
  'folder-tree': FolderTree,
  'hard-drive': HardDrive,
  help: CircleHelp,
  home: Home,
  info: Info,
  layout: LayoutDashboard,
  library: Library,
  list: List,
  menu: Menu,
  more: MoreHorizontal,
  play: Play,
  refresh: RefreshCw,
  search: Search,
  settings: Settings,
  shield: ShieldCheck,
  sliders: SlidersHorizontal,
  tag: Tag,
  upload: UploadCloud,
  user: UserCircle,
  users: Users,
  x: X,
};

export function ReaderIcon({
  name,
  className = '',
  size = 18,
}: {
  name: ReaderIconName;
  className?: string;
  size?: number;
}) {
  const Icon = icons[name];

  return (
    <Icon
      aria-hidden="true"
      className={`reader-icon ${className}`.trim()}
      size={size}
      strokeWidth={1.85}
    />
  );
}
