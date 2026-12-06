import {
  MessageCircle,
  ArrowLeft,
  ArrowRight,
  Bell,
  BookOpen,
  ChevronDown,
  Folder,
  Landmark,
  Languages,
  ListChecks,
  Pencil,
  Search,
  SlidersHorizontal,
  Trash2,
  UserRound,
  X,
} from 'lucide-react';

const icons = {
  help: MessageCircle,
  edit: Pencil,
  trash: Trash2,
  close: X,
  back: ArrowLeft,
  next: ArrowRight,
  notifications: Bell,
  explore: BookOpen,
  down: ChevronDown,
  documents: Folder,
  admin: Landmark,
  language: Languages,
  plans: ListChecks,
  search: Search,
  filters: SlidersHorizontal,
  profile: UserRound,
};

export function Icon({ name }: { name: keyof typeof icons }) {
  const Glyph = icons[name];
  return (
    <Glyph className="icon" strokeWidth={1.75} aria-hidden="true" focusable="false" />
  );
}
