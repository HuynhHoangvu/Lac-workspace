import { useCanManage } from "../lib/canManage";
import { confirmDialog } from "../components/confirm";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  SlideLayout,
  useCreateSlide,
  useCreateSlideDeck,
  useDeleteSlide,
  useDeleteSlideDeck,
  useDuplicateSlide,
  useSlideDeck,
  useSlideDecks,
  useUpdateSlide,
  useSlideEditing,
  useUpdateSlideDeck,
} from "../lib/slides";
import { uploadFile } from "../lib/files";
import { IconSlides, IconPaperclip, IconX, IconPlay, IconChevronLeft, IconChevronRight, IconPlus, IconCopy, IconBack } from "../components/Icons";
import { Modal } from "../components/motion";
import { toast } from "sonner";

const LAYOUT_LABELS: Record<SlideLayout, string> = {
  title_slide: "Tiêu đề",
  bullets: "Gạch đầu dòng",
  two_columns: "2 Cột song song",
  metric_highlight: "Điểm nhấn số liệu",
  quote: "Trích dẫn",
  blank: "Trang trống",
};

export function SlidesPage() {
  const [search, setSearch] = useState("");
  const { data: decks, isLoading: decksLoading } = useSlideDecks(search);
  const [selectedDeckId, setSelectedDeckId] = useState<string | null>(null);
  const [presentingDeckId, setPresentingDeckId] = useState<string | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);

  const deleteDeck = useDeleteSlideDeck();
  const can = useCanManage();

  // If a deck is open in studio editor
  if (selectedDeckId) {
    return (
      <SlideStudio
        deckId={selectedDeckId}
        onBack={() => setSelectedDeckId(null)}
        onPresent={() => setPresentingDeckId(selectedDeckId)}
      />
    );
  }

  // If presentation mode is active
  if (presentingDeckId) {
    return (
      <PresentationPlayer
        deckId={presentingDeckId}
        onExit={() => setPresentingDeckId(null)}
      />
    );
  }

  // Calculate stats
  const totalDecks = decks?.length ?? 0;
  const totalSlides = decks?.reduce((acc, d) => acc + (d.slide_count || 0), 0) ?? 0;

  return (
    <div className="enter flex h-full flex-col bg-slate-50/50 overflow-y-auto safe-bottom-nav">
      {/* ── LẠC Monochrome Hero Header ── */}
      <div className="hero rounded-b-[2rem] bg-black px-4 pt-6 pb-7 text-white shadow-xl sm:rounded-b-[2.5rem] sm:px-6 sm:pt-7 sm:pb-8">
        <div className="mx-auto max-w-6xl space-y-6">
          <div className="hero-top flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3 sm:items-center">
              <div className="hero-more flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/10 ring-1 ring-white/20 backdrop-blur-sm sm:h-12 sm:w-12">
                <IconSlides className="h-6 w-6 text-white" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-xl font-bold tracking-tight sm:text-2xl">
                    <span className="sm:hidden">Trình chiếu</span><span className="hidden sm:inline">Trình chiếu & Thuyết trình Trực quan (Slides)</span>
                  </h1>
                  <span className="hero-more rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-medium text-white/90">
                    LẠC Presentation
                  </span>
                </div>
                <p className="hero-more mt-0.5 text-xs text-white/70">
                  Kiến tạo bản thuyết trình ấn tượng, chuẩn hóa trực quan và trình diễn toàn màn hình mượt mà
                </p>
              </div>
            </div>

            <div className="hero-act flex w-full items-center gap-2 sm:w-auto sm:shrink-0">
              <button
                type="button"
                onClick={() => setShowCreateModal(true)}
                className="touch-target-row flex w-full items-center justify-center gap-1.5 rounded-xl bg-white px-4 py-2 text-xs font-semibold text-black shadow-md transition-all motion-reduce:transition-none hover:scale-[1.02] hover:bg-white/90 active:scale-[0.98] sm:w-auto md:min-h-0"
              >
                <IconPlus className="inline-block h-3.5 w-3.5 align-[-2px]" /><span>Bản trình chiếu mới</span>
              </button>
            </div>
          </div>

          {/* Stats Bar */}
          <div className="hero-more grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-2xl bg-white/5 border border-white/10 p-3.5 backdrop-blur-sm">
              <span className="text-[11px] font-medium text-white/60">Tổng bản thuyết trình</span>
              <p className="mt-1 text-2xl font-bold tracking-tight text-white">{totalDecks}</p>
              <span className="text-[11px] text-white/40">trong không gian làm việc</span>
            </div>

            <div className="rounded-2xl bg-white/5 border border-white/10 p-3.5 backdrop-blur-sm">
              <span className="text-[11px] font-medium text-white/60">Tổng số trang slide</span>
              <p className="mt-1 text-2xl font-bold tracking-tight text-white">{totalSlides}</p>
              <span className="text-[11px] text-white/40">đã được tạo</span>
            </div>

            <div className="rounded-2xl bg-white/5 border border-white/10 p-3.5 backdrop-blur-sm">
              <span className="text-[11px] font-medium text-white/60">Định dạng hiển thị</span>
              <p className="mt-1 text-xl font-bold tracking-tight text-white">16:9 / 4:3</p>
              <span className="text-[11px] text-white/40">tương thích mọi màn hình</span>
            </div>

            <div className="rounded-2xl bg-white/5 border border-white/10 p-3.5 backdrop-blur-sm">
              <span className="text-[11px] font-medium text-white/60">Chế độ diễn giả</span>
              <p className="mt-1 text-xl font-bold tracking-tight text-emerald-400">Speaker Notes</p>
              <span className="text-[11px] text-white/40">hỗ trợ thuyết trình chuyên nghiệp</span>
            </div>
          </div>
        </div>
      </div>

      {/* ── Main Content Area ── */}
      <div className="mx-auto w-full max-w-6xl space-y-3 px-4 py-3 sm:space-y-6 sm:py-6">
        {/* Search & Filter */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:w-72">
            <input
              type="text"
              placeholder="Tìm kiếm bản trình chiếu..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="input-mobile-safe w-full rounded-xl border border-gray-200 bg-white px-3.5 py-2 text-xs placeholder:text-gray-400 shadow-sm focus:border-black focus:outline-none focus:ring-1 focus:ring-black md:h-9"
            />
          </div>
        </div>

        {/* Decks Grid */}
        {decksLoading && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className="h-48 rounded-2xl bg-white border border-gray-200 animate-pulse" />
            <div className="h-48 rounded-2xl bg-white border border-gray-200 animate-pulse" />
            <div className="h-48 rounded-2xl bg-white border border-gray-200 animate-pulse" />
          </div>
        )}

        {!decksLoading && (!decks || decks.length === 0) && (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-gray-300 bg-white p-12 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gray-100 text-gray-400">
              <IconSlides className="h-6 w-6" />
            </div>
            <h3 className="mt-3 text-sm font-semibold text-gray-900">Chưa có bản trình chiếu nào</h3>
            <p className="mt-1 text-xs text-gray-500 max-w-sm">
              Tạo bản trình chiếu mới để bắt đầu thiết kế các trang slide thuyết trình chuyên nghiệp.
            </p>
            <button
              onClick={() => setShowCreateModal(true)}
              className="mt-4 rounded-xl bg-black px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-gray-800 transition-colors"
            >
              Tạo bản trình chiếu
            </button>
          </div>
        )}

        {!decksLoading && decks && decks.length > 0 && (
          <div className="enter grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {decks.map((deck) => (
              <div
                key={deck.id}
                className="group relative flex flex-col justify-between overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm transition-all hover:border-gray-400 hover:shadow-md"
              >
                {/* 16:9 Thumbnail Header */}
                <div
                  onClick={() => setSelectedDeckId(deck.id)}
                  className="aspect-video w-full bg-slate-900 p-4 flex flex-col justify-between cursor-pointer border-b border-gray-100 transition-transform group-hover:scale-[1.01]"
                >
                  <div className="flex items-center justify-between">
                    <span className="rounded-md bg-white/20 px-2 py-0.5 text-[10px] font-semibold text-white backdrop-blur-sm">
                      {deck.aspect_ratio || "16:9"}
                    </span>
                    <span className="rounded-md bg-white/10 px-2 py-0.5 text-[10px] text-white/80">
                      {deck.slide_count} slides
                    </span>
                  </div>
                  <div className="space-y-1">
                    <h4 className="text-sm font-bold text-white line-clamp-2 leading-snug">
                      {deck.title}
                    </h4>
                    <p className="text-[11px] text-white/60 line-clamp-1">
                      {deck.description || "Bản trình chiếu LẠC"}
                    </p>
                  </div>
                </div>

                {/* Body info & Actions */}
                <div className="p-4 space-y-3">
                  <div className="flex items-center justify-between text-xs text-gray-500">
                    <span className="truncate">{deck.creator_name || "Thành viên"}</span>
                    <span className="text-[11px] text-gray-400">
                      {new Date(deck.updated_at).toLocaleDateString("vi-VN")}
                    </span>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-gray-100">
                    <button
                      type="button"
                      onClick={() => setPresentingDeckId(deck.id)}
                      className="touch-target-row flex items-center gap-1.5 text-xs font-semibold text-black transition-colors motion-reduce:transition-none hover:text-gray-700 md:min-h-0"
                      title="Bắt đầu thuyết trình toàn màn hình"
                    >
                      <IconPlay className="w-3 h-3" />
                      <span>Trình chiếu</span>
                    </button>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedDeckId(deck.id)}
                        className="touch-target-row rounded-lg border border-gray-200 px-3 py-1 text-xs font-medium text-gray-700 transition-colors motion-reduce:transition-none hover:bg-gray-50 md:min-h-0 md:px-2.5"
                      >
                        Chỉnh sửa
                      </button>
                      {can(deck.created_by) && (
                        <button
                          type="button"
                          onClick={async () => {
                            if (await confirmDialog({ title: `Xoá bản trình chiếu "${deck.title}"?`, confirmLabel: "Xoá", danger: true })) {
                              void deleteDeck.mutateAsync(deck.id);
                            }
                          }}
                          className="touch-target flex items-center justify-center p-1 text-gray-400 transition-colors motion-reduce:transition-none hover:text-rose-600 md:min-h-0 md:min-w-0"
                          title="Xoá bản trình chiếu"
                        >
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M3 6h18M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
                          </svg>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Create Deck Modal */}
      {showCreateModal && (
        <CreateDeckModal
          onClose={() => setShowCreateModal(false)}
          onCreated={(newDeckId) => {
            setShowCreateModal(false);
            setSelectedDeckId(newDeckId);
          }}
        />
      )}
    </div>
  );
}

// ── SLIDE STUDIO / CANVAS EDITOR ──────────────────────────────────────────────

function SlideStudio({
  deckId,
  onBack,
  onPresent,
}: {
  deckId: string;
  onBack: () => void;
  onPresent: () => void;
}) {
  const { data: deck, isLoading } = useSlideDeck(deckId);
  const [activeSlideIndex, setActiveSlideIndex] = useState(0);
  const [showNotes, setShowNotes] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const createSlide = useCreateSlide();
  const updateSlide = useUpdateSlide();
  const deleteSlide = useDeleteSlide();
  const duplicateSlide = useDuplicateSlide();
  const updateDeck = useUpdateSlideDeck();

  const slides = deck?.slides ?? [];
  const currentSlide = slides[activeSlideIndex] ?? slides[0];
  const editing = useSlideEditing(currentSlide?.id);
  const lockedBy = editing && !editing.mine && editing.editing_by ? editing.editing_name || "Người khác" : "";

  // In-place slide content updater
  const handleContentChange = (key: string, value: unknown) => {
    if (!currentSlide) return;
    const nextContent = { ...currentSlide.content, [key]: value };
    void updateSlide.mutateAsync({
      slideId: currentSlide.id,
      deckId,
      content: nextContent,
    });
  };

  const handleTitleChange = (title: string) => {
    if (!currentSlide) return;
    void updateSlide.mutateAsync({
      slideId: currentSlide.id,
      deckId,
      title,
    });
  };

  const handleSubtitleChange = (subtitle: string) => {
    if (!currentSlide) return;
    void updateSlide.mutateAsync({
      slideId: currentSlide.id,
      deckId,
      subtitle,
    });
  };

  const handleLayoutChange = (layout: SlideLayout) => {
    if (!currentSlide) return;
    void updateSlide.mutateAsync({
      slideId: currentSlide.id,
      deckId,
      layout,
    });
  };

  const handleBackgroundChange = (value: string, textColor: string) => {
    if (!currentSlide) return;
    void updateSlide.mutateAsync({
      slideId: currentSlide.id,
      deckId,
      background: { type: "color", value, text_color: textColor },
    });
  };

  const handleNotesChange = (notes: string) => {
    if (!currentSlide) return;
    void updateSlide.mutateAsync({
      slideId: currentSlide.id,
      deckId,
      notes,
    });
  };

  // Standard File upload integration via lib/files.ts
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !currentSlide) return;
    try {
      setUploading(true);
      const record = await uploadFile(file);
      const nextAttachments = [...(currentSlide.attachments || []), record.id];
      await updateSlide.mutateAsync({
        slideId: currentSlide.id,
        deckId,
        attachments: nextAttachments,
      });
    } catch (err) {
      toast.error("Tải tệp đính kèm thất bại: " + (err instanceof Error ? err.message : String(err)));
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  // Keyboard shortcut: F5 to present
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "F5") {
        e.preventDefault();
        onPresent();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onPresent]);

  if (isLoading || !deck) {
    return (
      <div className="flex h-full items-center justify-center bg-gray-50">
        <p className="text-xs text-gray-500">Đang tải bản trình chiếu...</p>
      </div>
    );
  }

  const bgColor = currentSlide?.background?.value || "#ffffff";
  const textColor = currentSlide?.background?.text_color || (bgColor === "#000000" || bgColor === "#0a0a0a" ? "#ffffff" : "#000000");

  return (
    <div className="flex h-full flex-col bg-gray-100 overflow-hidden select-none md:select-auto">
      {/* Studio Top Bar */}
      <header className="z-10 flex shrink-0 flex-col gap-2 border-b border-gray-200 bg-white px-3 py-2 sm:px-4 md:h-14 md:flex-row md:items-center md:justify-between md:py-0">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <button
            type="button"
            onClick={onBack}
            className="touch-target flex shrink-0 items-center justify-center rounded-xl border border-gray-200 p-2 text-gray-600 transition-colors motion-reduce:transition-none hover:bg-gray-50 hover:text-black md:h-9 md:w-9 md:min-h-0 md:min-w-0"
            title="Quay lại danh sách"
          >
            <IconBack className="h-4 w-4" />
          </button>
          <div className="min-w-0 flex-1">
            <input
              type="text"
              value={deck.title}
              onChange={(e) => updateDeck.mutate({ id: deck.id, title: e.target.value })}
              className="w-full min-w-0 border-b border-transparent bg-transparent px-1 text-sm font-bold text-gray-900 hover:border-gray-300 focus:border-black focus:outline-none"
            />
            <p className="truncate px-1 text-[11px] text-gray-400">
              {deck.aspect_ratio || "16:9"} · {slides.length} trang slide
            </p>
          </div>
        </div>

        <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-0.5 md:shrink-0 md:pb-0">
          {/* Add Slide */}
          <button
            type="button"
            onClick={() => {
              void createSlide.mutateAsync({
                deckId,
                layout: "bullets",
                title: "Trang slide mới",
                subtitle: "Nhập nội dung thuyết trình",
              });
              setActiveSlideIndex(slides.length);
            }}
            className="touch-target-row shrink-0 whitespace-nowrap rounded-xl border border-gray-200 bg-gray-50 px-3 py-1.5 text-xs font-semibold text-gray-700 transition-colors motion-reduce:transition-none hover:bg-gray-100 md:min-h-0"
          >
            <IconPlus className="mr-1 inline-block h-3.5 w-3.5 align-[-2px]" />
            Trang mới
          </button>

          {/* Toggle Speaker Notes */}
          <button
            type="button"
            onClick={() => setShowNotes(!showNotes)}
            className={`touch-target-row shrink-0 whitespace-nowrap rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors motion-reduce:transition-none md:min-h-0 ${
              showNotes ? "border-black bg-black text-white" : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
            }`}
          >
            Ghi chú diễn giả
          </button>

          {/* Export to PPTX Button */}
          <button
            type="button"
            onClick={async () => {
              try {
                toast.info("Đang tạo tệp PowerPoint (.pptx)...");
                const { exportDeckToPptx } = await import("../lib/officeExport"); // 765 KB, only when used
                await exportDeckToPptx(deck, slides);
                toast.success("Đã xuất tệp PowerPoint (.pptx) thành công!");
              } catch (err) {
                toast.error("Không thể xuất PPTX: " + (err instanceof Error ? err.message : String(err)));
              }
            }}
            className="touch-target-row flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 shadow-xs transition-colors motion-reduce:transition-none hover:bg-slate-50 md:min-h-0"
            title="Tải về tệp trình chiếu PowerPoint chuẩn (.pptx)"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="shrink-0">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="7 10 12 15 17 10" />
              <line x1="12" y1="15" x2="12" y2="3" />
            </svg>
            <span>Xuất PPTX</span>
          </button>

          {/* Present Button */}
          <button
            type="button"
            onClick={onPresent}
            className="touch-target-row flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-black px-4 py-1.5 text-xs font-bold text-white shadow transition-all motion-reduce:transition-none hover:scale-105 hover:bg-gray-800 active:scale-95 md:min-h-0"
          >
            <IconPlay className="w-3 h-3 shrink-0" />
            <span>Trình chiếu (F5)</span>
          </button>
        </div>
      </header>

      {/* Studio Workspace */}
      <div className="flex flex-1 flex-col overflow-hidden md:flex-row">
        {/* Left Slide Strip (horizontal strip on mobile, left rail on md+) */}
        <div className="w-full shrink-0 border-b border-gray-200 bg-white p-2.5 md:w-56 md:space-y-3 md:overflow-y-auto md:border-b-0 md:border-r md:p-3">
          <div className="mb-1.5 px-1 text-[11px] font-bold uppercase tracking-wider text-gray-400 md:mb-0">
            Danh sách Slide ({slides.length})
          </div>

          <div className="no-scrollbar keep-scroll flex gap-2 overflow-x-auto pb-1 md:block md:space-y-2 md:overflow-x-visible md:pb-0">
            {slides.map((s, idx) => (
              <div
                key={s.id}
                onClick={() => setActiveSlideIndex(idx)}
                className={`group relative w-36 shrink-0 cursor-pointer rounded-xl border p-2 transition-all motion-reduce:transition-none md:w-full md:p-2.5 ${
                  idx === activeSlideIndex
                    ? "border-black bg-gray-50 ring-2 ring-black/10 shadow-sm"
                    : "border-gray-200 bg-white hover:border-gray-300 hover:bg-gray-50/50"
                }`}
              >
                <div className="flex items-center justify-between text-[11px] text-gray-400 mb-1">
                  <span className="font-bold text-gray-600">#{idx + 1}</span>
                  <span className="truncate text-[10px] ml-1">{LAYOUT_LABELS[s.layout] || s.layout}</span>
                </div>
                <div className="aspect-video w-full rounded-md bg-slate-900/5 border border-gray-100 p-2 overflow-hidden flex flex-col justify-center">
                  <p className="text-[11px] font-bold text-gray-800 truncate leading-tight">
                    {s.title || "Chưa có tiêu đề"}
                  </p>
                  <p className="text-[9px] text-gray-400 truncate mt-0.5">
                    {s.subtitle || "..."}
                  </p>
                </div>

                {/* Hover / mobile actions */}
                <div className="absolute top-1.5 right-1.5 flex items-center gap-1 rounded-md border border-gray-200 bg-white/95 p-0.5 shadow-sm md:hidden md:group-hover:flex">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void duplicateSlide.mutateAsync({ slideId: s.id, deckId });
                    }}
                    className="p-1 text-xs text-gray-500 hover:text-black"
                    title="Nhân bản slide"
                  >
                    <IconCopy className="h-3.5 w-3.5" />
                  </button>
                  {slides.length > 1 && (
                    <button
                      type="button"
                      onClick={async (e) => {
                        e.stopPropagation();
                        if (await confirmDialog({ title: "Xoá trang slide này?", confirmLabel: "Xoá", danger: true })) {
                          void deleteSlide.mutateAsync({ slideId: s.id, deckId });
                          if (activeSlideIndex >= slides.length - 1) {
                            setActiveSlideIndex(Math.max(0, slides.length - 2));
                          }
                        }
                      }}
                      className="flex items-center justify-center p-1 text-gray-500 hover:text-rose-600"
                      title="Xoá slide"
                    >
                      <IconX className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Center Canvas & Control Bar */}
        <div className="flex flex-1 flex-col overflow-hidden bg-gray-100">
          <fieldset disabled={!!lockedBy} className="contents">
          {lockedBy && (
            <p role="status" className="shrink-0 border-b border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 md:px-6">
              {lockedBy} đang sửa slide này. Bạn vẫn xem được, sửa được khi họ chuyển sang slide khác.
            </p>
          )}
          {/* Slide Formatting Toolbar */}
          <div className="no-scrollbar flex items-center gap-3 overflow-x-auto border-b border-gray-200 bg-white px-3 py-2 md:flex-wrap md:justify-between md:px-6 md:py-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 shrink-0 text-xs font-semibold text-gray-500">Bố cục:</span>
              {(Object.keys(LAYOUT_LABELS) as SlideLayout[]).map((l) => (
                <button
                  type="button"
                  key={l}
                  onClick={() => handleLayoutChange(l)}
                  className={`touch-target-row shrink-0 whitespace-nowrap rounded-lg px-2.5 py-1 text-xs font-medium transition-colors motion-reduce:transition-none md:min-h-0 ${
                    currentSlide?.layout === l
                      ? "bg-black text-white"
                      : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                  }`}
                >
                  {LAYOUT_LABELS[l]}
                </button>
              ))}
            </div>

            <div className="flex shrink-0 items-center gap-3">
              <div className="flex shrink-0 items-center gap-1.5">
                <span className="shrink-0 text-xs font-semibold text-gray-500">Màu nền:</span>
                <button
                  type="button"
                  onClick={() => handleBackgroundChange("#ffffff", "#000000")}
                  className="h-7 w-7 shrink-0 rounded-full border border-gray-300 bg-white shadow-sm hover:scale-110 md:h-5 md:w-5"
                  title="Sáng (Trắng)"
                />
                <button
                  type="button"
                  onClick={() => handleBackgroundChange("#000000", "#ffffff")}
                  className="h-7 w-7 shrink-0 rounded-full border border-gray-700 bg-black shadow-sm hover:scale-110 md:h-5 md:w-5"
                  title="Tối (Đen LẠC)"
                />
                <button
                  type="button"
                  onClick={() => handleBackgroundChange("#0f172a", "#ffffff")}
                  className="h-7 w-7 shrink-0 rounded-full border border-slate-700 bg-slate-900 shadow-sm hover:scale-110 md:h-5 md:w-5"
                  title="Xanh Slate"
                />
                <button
                  type="button"
                  onClick={() => handleBackgroundChange("#f8fafc", "#0f172a")}
                  className="h-7 w-7 shrink-0 rounded-full border border-slate-200 bg-slate-50 shadow-sm hover:scale-110 md:h-5 md:w-5"
                  title="Xám nhạt"
                />
              </div>

              {/* Upload Attachment */}
              <div className="shrink-0">
                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handleFileUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading}
                  className="touch-target-row whitespace-nowrap rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50 md:min-h-0"
                  title="Đính kèm tệp / hình ảnh vào slide"
                >
                  {uploading ? (
                    "Đang tải..."
                  ) : (
                    <span className="inline-flex items-center gap-1.5">
                      <IconPaperclip className="w-3.5 h-3.5 shrink-0" />
                      <span>Đính kèm tệp</span>
                    </span>
                  )}
                </button>
              </div>
            </div>
          </div>

          {/* Canvas Viewport */}
          <div className="flex flex-1 items-start justify-center overflow-y-auto p-3 safe-bottom-nav sm:items-center sm:p-6">
            {currentSlide && (
              <div
                className="flex w-full max-w-4xl flex-col justify-between overflow-hidden rounded-2xl border border-gray-200 p-4 shadow-2xl transition-all motion-reduce:transition-none sm:p-8 md:p-10"
                style={{
                  aspectRatio: deck.aspect_ratio === "4:3" ? "4/3" : "16/9",
                  backgroundColor: bgColor,
                  color: textColor,
                }}
              >
                {/* Slide Top Titles */}
                <div className="space-y-2">
                  <input
                    type="text"
                    value={currentSlide.title}
                    onChange={(e) => handleTitleChange(e.target.value)}
                    placeholder="Nhấp để nhập tiêu đề trang slide..."
                    className="w-full text-2xl sm:text-3xl font-extrabold bg-transparent border-b border-transparent hover:border-gray-300/40 focus:border-black/50 focus:outline-none"
                    style={{ color: textColor }}
                  />
                  <input
                    type="text"
                    value={currentSlide.subtitle}
                    onChange={(e) => handleSubtitleChange(e.target.value)}
                    placeholder="Nhấp để nhập phụ đề hoặc mô tả ngắn..."
                    className="w-full text-sm sm:text-base font-medium opacity-70 bg-transparent border-b border-transparent hover:border-gray-300/40 focus:border-black/50 focus:outline-none"
                    style={{ color: textColor }}
                  />
                </div>

                {/* Layout Content Body */}
                <div className="my-auto py-4">
                  {currentSlide.layout === "title_slide" && (
                    <div className="space-y-3 pt-6 border-t border-current/15">
                      <input
                        type="text"
                        value={(currentSlide.content.presenter as string) || ""}
                        onChange={(e) => handleContentChange("presenter", e.target.value)}
                        placeholder="Người thuyết trình: Tên diễn giả / Ban tổ chức..."
                        className="w-full text-sm font-semibold opacity-90 bg-transparent focus:outline-none"
                        style={{ color: textColor }}
                      />
                      <input
                        type="text"
                        value={(currentSlide.content.date as string) || ""}
                        onChange={(e) => handleContentChange("date", e.target.value)}
                        placeholder="Thời gian: Tháng 10, 2026..."
                        className="w-full text-xs opacity-60 bg-transparent focus:outline-none"
                        style={{ color: textColor }}
                      />
                    </div>
                  )}

                  {currentSlide.layout === "bullets" && (
                    <div className="space-y-3">
                      {(((currentSlide.content.bullets as string[]) || []).map((b, bIdx) => (
                        <div key={bIdx} className="flex items-start gap-2.5">
                          <span className="text-lg leading-none mt-1 opacity-60">•</span>
                          <input
                            type="text"
                            value={b}
                            onChange={(e) => {
                              const bullets = [...((currentSlide.content.bullets as string[]) || [])];
                              bullets[bIdx] = e.target.value;
                              handleContentChange("bullets", bullets);
                            }}
                            className="flex-1 text-sm sm:text-base bg-transparent border-b border-transparent hover:border-current/20 focus:border-current/40 focus:outline-none"
                            style={{ color: textColor }}
                          />
                          <button
                            onClick={() => {
                              const bullets = ((currentSlide.content.bullets as string[]) || []).filter((_, i) => i !== bIdx);
                              handleContentChange("bullets", bullets);
                            }}
                            className="opacity-40 hover:opacity-100 p-0.5 text-slate-500 hover:text-black"
                          >
                            <IconX className="w-3 h-3" />
                          </button>
                        </div>
                      )))}
                      <button
                        onClick={() => {
                          const bullets = [...((currentSlide.content.bullets as string[]) || []), "Ý bổ sung mới..."];
                          handleContentChange("bullets", bullets);
                        }}
                        className="text-xs font-semibold opacity-70 hover:opacity-100 underline mt-2"
                      >
                        <IconPlus className="mr-1 inline-block h-3.5 w-3.5 align-[-2px]" />
                        Thêm gạch đầu dòng
                      </button>
                    </div>
                  )}

                  {currentSlide.layout === "two_columns" && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                      <div className="rounded-xl border border-current/15 p-4 space-y-2 bg-current/5">
                        <input
                          type="text"
                          value={(currentSlide.content.col1_title as string) || ""}
                          onChange={(e) => handleContentChange("col1_title", e.target.value)}
                          placeholder="Tiêu đề cột 1..."
                          className="w-full text-sm font-bold bg-transparent focus:outline-none"
                          style={{ color: textColor }}
                        />
                        <textarea
                          rows={4}
                          value={(currentSlide.content.col1_text as string) || ""}
                          onChange={(e) => handleContentChange("col1_text", e.target.value)}
                          placeholder="Nội dung cột 1..."
                          className="w-full text-xs leading-relaxed bg-transparent focus:outline-none resize-none"
                          style={{ color: textColor }}
                        />
                      </div>

                      <div className="rounded-xl border border-current/15 p-4 space-y-2 bg-current/5">
                        <input
                          type="text"
                          value={(currentSlide.content.col2_title as string) || ""}
                          onChange={(e) => handleContentChange("col2_title", e.target.value)}
                          placeholder="Tiêu đề cột 2..."
                          className="w-full text-sm font-bold bg-transparent focus:outline-none"
                          style={{ color: textColor }}
                        />
                        <textarea
                          rows={4}
                          value={(currentSlide.content.col2_text as string) || ""}
                          onChange={(e) => handleContentChange("col2_text", e.target.value)}
                          placeholder="Nội dung cột 2..."
                          className="w-full text-xs leading-relaxed bg-transparent focus:outline-none resize-none"
                          style={{ color: textColor }}
                        />
                      </div>
                    </div>
                  )}

                  {currentSlide.layout === "metric_highlight" && (
                    <div className="space-y-3 text-center py-4">
                      <input
                        type="text"
                        value={(currentSlide.content.metric as string) || ""}
                        onChange={(e) => handleContentChange("metric", e.target.value)}
                        placeholder="VD: 15,000+ / 99.9%"
                        className="w-full text-5xl sm:text-6xl font-black text-center tracking-tight bg-transparent focus:outline-none"
                        style={{ color: textColor }}
                      />
                      <input
                        type="text"
                        value={(currentSlide.content.metric_label as string) || ""}
                        onChange={(e) => handleContentChange("metric_label", e.target.value)}
                        placeholder="Mô tả chỉ số (VD: Người dùng hoạt động hàng tháng)..."
                        className="w-full text-base font-semibold text-center opacity-80 bg-transparent focus:outline-none"
                        style={{ color: textColor }}
                      />
                      <input
                        type="text"
                        value={(currentSlide.content.detail as string) || ""}
                        onChange={(e) => handleContentChange("detail", e.target.value)}
                        placeholder="Thông tin phụ trợ hoặc giải thích thêm..."
                        className="w-full text-xs text-center opacity-60 bg-transparent focus:outline-none"
                        style={{ color: textColor }}
                      />
                    </div>
                  )}

                  {currentSlide.layout === "quote" && (
                    <div className="space-y-4 px-6 text-center">
                      <textarea
                        rows={3}
                        value={(currentSlide.content.quote as string) || ""}
                        onChange={(e) => handleContentChange("quote", e.target.value)}
                        placeholder="Nhập câu trích dẫn hoặc thông điệp cốt lõi..."
                        className="w-full text-xl sm:text-2xl font-serif italic text-center leading-relaxed bg-transparent focus:outline-none resize-none"
                        style={{ color: textColor }}
                      />
                      <input
                        type="text"
                        value={(currentSlide.content.author as string) || ""}
                        onChange={(e) => handleContentChange("author", e.target.value)}
                        placeholder="— Tên tác giả / Nguồn trích dẫn"
                        className="w-full text-xs font-semibold text-center opacity-70 bg-transparent focus:outline-none"
                        style={{ color: textColor }}
                      />
                    </div>
                  )}

                  {currentSlide.layout === "blank" && (
                    <div className="py-12 text-center text-xs opacity-40">
                      Trang slide trống. Tuỳ ý thiết kế hoặc đính kèm tài liệu.
                    </div>
                  )}
                </div>

                {/* Slide Footer */}
                <div className="flex items-center justify-between text-[11px] opacity-50 pt-3 border-t border-current/15">
                  <span>{deck.title}</span>
                  <span>{activeSlideIndex + 1} / {slides.length}</span>
                </div>
              </div>
            )}
          </div>

          {/* Speaker Notes Drawer (Collapsible) */}
          <AnimatePresence>
            {showNotes && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 160, opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                className="flex max-h-[40dvh] shrink-0 flex-col border-t border-gray-300 bg-white p-3 shadow-inner sm:p-4"
              >
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-gray-800">
                      Ghi chú dành riêng cho diễn giả (Speaker Notes)
                    </span>
                    <span className="hidden text-[11px] text-gray-400 sm:inline">
                      (Chỉ hiển thị với người thuyết trình trong lúc trình diễn)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowNotes(false)}
                    className="touch-target-row flex shrink-0 items-center gap-1 text-xs text-gray-500 hover:text-black md:min-h-0"
                  >
                    <span>Thu gọn</span>
                    <IconX className="w-3 h-3" />
                  </button>
                </div>
                <textarea
                  value={currentSlide?.notes || ""}
                  onChange={(e) => handleNotesChange(e.target.value)}
                  placeholder="Ghi chú các điểm cần nói, thời lượng phân bổ, câu hỏi mở đầu..."
                  className="input-mobile-safe w-full flex-1 resize-none rounded-xl border border-gray-200 p-2.5 text-xs focus:border-black focus:outline-none"
                />
              </motion.div>
            )}
          </AnimatePresence>
          </fieldset>
        </div>
      </div>
    </div>
  );
}

// ── PRESENTATION PLAYER (FULL SCREEN) ─────────────────────────────────────────

function PresentationPlayer({
  deckId,
  onExit,
}: {
  deckId: string;
  onExit: () => void;
}) {
  const { data: deck } = useSlideDeck(deckId);
  const [slideIndex, setSlideIndex] = useState(0);
  const [showNotesHUD, setShowNotesHUD] = useState(false);

  const slides = deck?.slides ?? [];
  const current = slides[slideIndex] ?? slides[0];

  const nextSlide = () => {
    if (slideIndex < slides.length - 1) {
      setSlideIndex((i) => i + 1);
    }
  };

  const prevSlide = () => {
    if (slideIndex > 0) {
      setSlideIndex((i) => i - 1);
    }
  };

  // Keyboard navigation
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight" || e.key === "ArrowDown" || e.key === " ") {
        e.preventDefault();
        nextSlide();
      } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
        e.preventDefault();
        prevSlide();
      } else if (e.key === "Escape") {
        e.preventDefault();
        onExit();
      } else if (e.key === "n" || e.key === "N") {
        setShowNotesHUD((v) => !v);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  });

  if (!deck || !current) return null;

  const bgColor = current.background?.value || "#000000";
  const textColor = current.background?.text_color || (bgColor === "#000000" || bgColor === "#0a0a0a" ? "#ffffff" : "#000000");

  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black select-none">
      {/* Active Slide Canvas Viewport */}
      <div
        className="flex h-full w-full flex-col justify-between overflow-y-auto p-5 sm:p-12 md:p-20"
        style={{
          backgroundColor: bgColor,
          color: textColor,
        }}
      >
        {/* Top Titles */}
        <div className="space-y-3">
          <h1 className="text-2xl font-black leading-tight tracking-tight sm:text-4xl md:text-6xl">
            {current.title}
          </h1>
          {current.subtitle && (
            <p className="text-base font-medium opacity-75 sm:text-xl md:text-2xl">
              {current.subtitle}
            </p>
          )}
        </div>

        {/* Center Content */}
        <div className="my-auto py-6">
          {current.layout === "title_slide" && (
            <div className="space-y-3 pt-6 border-t border-current/20">
              {current.content.presenter && (
                <p className="text-xl font-bold opacity-90">{current.content.presenter as string}</p>
              )}
              {current.content.date && (
                <p className="text-sm opacity-60">{current.content.date as string}</p>
              )}
            </div>
          )}

          {current.layout === "bullets" && (
            <ul className="space-y-4">
              {(((current.content.bullets as string[]) || []).map((b, i) => (
                <li key={i} className="flex items-start gap-3 text-base sm:gap-4 sm:text-xl md:text-2xl">
                  <span className="opacity-60">•</span>
                  <span>{b}</span>
                </li>
              )))}
            </ul>
          )}

          {current.layout === "two_columns" && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-10">
              <div className="rounded-2xl border border-current/20 p-4 sm:p-6 bg-current/5 space-y-3">
                <h3 className="text-lg sm:text-xl font-bold">{current.content.col1_title as string}</h3>
                <p className="text-sm sm:text-base leading-relaxed opacity-80">{current.content.col1_text as string}</p>
              </div>
              <div className="rounded-2xl border border-current/20 p-4 sm:p-6 bg-current/5 space-y-3">
                <h3 className="text-lg sm:text-xl font-bold">{current.content.col2_title as string}</h3>
                <p className="text-sm sm:text-base leading-relaxed opacity-80">{current.content.col2_text as string}</p>
              </div>
            </div>
          )}

          {current.layout === "metric_highlight" && (
            <div className="space-y-4 text-center">
              <div className="text-4xl font-black tracking-tight sm:text-7xl md:text-9xl">{current.content.metric as string}</div>
              <p className="text-lg sm:text-2xl font-semibold opacity-90">{current.content.metric_label as string}</p>
              {current.content.detail && (
                <p className="text-sm sm:text-base opacity-60">{current.content.detail as string}</p>
              )}
            </div>
          )}

          {current.layout === "quote" && (
            <div className="space-y-6 text-center max-w-4xl mx-auto">
              <blockquote className="text-xl font-serif italic leading-relaxed sm:text-3xl md:text-4xl">
                "{current.content.quote as string}"
              </blockquote>
              {current.content.author && (
                <p className="text-base sm:text-lg font-semibold opacity-80">— {current.content.author as string}</p>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between text-xs opacity-50 pt-4 border-t border-current/15">
          <span>{deck.title}</span>
          <span>{slideIndex + 1} / {slides.length}</span>
        </div>
      </div>

      {/* Speaker Notes Overlay HUD (toggled with 'N') */}
      <AnimatePresence>
        {showNotesHUD && (
          <motion.div
            initial={{ opacity: 0, y: 50 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 50 }}
            className="absolute bottom-20 left-3 right-3 z-20 mx-auto max-w-2xl rounded-2xl border border-white/20 bg-black/80 p-4 text-white shadow-2xl backdrop-blur-md sm:left-10 sm:right-10"
          >
            <div className="flex items-center justify-between text-xs font-bold text-white/70 mb-1">
              <span>Ghi chú diễn giả (Phím tắt: N)</span>
              <button type="button" onClick={() => setShowNotesHUD(false)} className="touch-target flex items-center justify-center p-0.5 hover:text-white md:min-h-0 md:min-w-0">
                <IconX className="w-3.5 h-3.5" />
              </button>
            </div>
            <p className="text-xs text-white/90 leading-relaxed whitespace-pre-wrap">
              {current.notes || "(Không có ghi chú nào cho slide này)"}
            </p>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Floating HUD Controller */}
      <div className="no-scrollbar keep-scroll absolute bottom-5 flex max-w-[calc(100vw-1.5rem)] items-center gap-2 overflow-x-auto rounded-full border border-white/20 bg-black/75 px-3 py-1.5 text-white shadow-2xl backdrop-blur-md transition-opacity motion-reduce:transition-none sm:gap-3 sm:px-4 sm:py-2 md:opacity-25 md:hover:opacity-100">
        <button
          type="button"
          onClick={prevSlide}
          disabled={slideIndex === 0}
          className="touch-target flex shrink-0 items-center justify-center rounded-full p-1.5 hover:bg-white/10 disabled:opacity-30 md:min-h-0 md:min-w-0"
          title="Slide trước"
        >
          <IconChevronLeft className="w-4 h-4" />
        </button>
        <span className="shrink-0 whitespace-nowrap px-2 text-xs font-semibold">
          {slideIndex + 1} / {slides.length}
        </span>
        <button
          type="button"
          onClick={nextSlide}
          disabled={slideIndex === slides.length - 1}
          className="touch-target flex shrink-0 items-center justify-center rounded-full p-1.5 hover:bg-white/10 disabled:opacity-30 md:min-h-0 md:min-w-0"
          title="Slide kế tiếp"
        >
          <IconChevronRight className="w-4 h-4" />
        </button>
        <div className="h-4 w-px shrink-0 bg-white/20" />
        <button
          type="button"
          onClick={() => setShowNotesHUD(!showNotesHUD)}
          className={`touch-target-row shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors motion-reduce:transition-none md:min-h-0 ${
            showNotesHUD ? "bg-white text-black" : "hover:bg-white/10 text-white"
          }`}
          title="Bật/Tắt ghi chú diễn giả (N)"
        >
          Ghi chú
        </button>
        <button
          type="button"
          onClick={onExit}
          className="touch-target-row flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-xs text-white/80 hover:bg-white/10 hover:text-white md:min-h-0"
          title="Thoát trình chiếu (Esc)"
        >
          <span>Thoát</span>
          <IconX className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

// ── CREATE DECK MODAL ─────────────────────────────────────────────────────────

function CreateDeckModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (newDeckId: string) => void;
}) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [aspectRatio, setAspectRatio] = useState<"16:9" | "4:3">("16:9");
  const createDeck = useCreateSlideDeck();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;

    const deck = await createDeck.mutateAsync({
      title: title.trim(),
      description: description.trim(),
      aspect_ratio: aspectRatio,
    });
    onCreated(deck.id);
  };

  return (
    <Modal open onClose={onClose} title="Tạo Bản Trình Chiếu Mới" size="md">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">
            Tiêu đề bản thuyết trình *
          </label>
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="VD: Kế hoạch Kinh doanh Q4, Giới thiệu Sản phẩm..."
            className="input-mobile-safe w-full rounded-xl border border-gray-300 px-3 py-2 text-sm focus:border-black focus:outline-none focus:ring-1 focus:ring-black"
          />
        </div>

        <div>
          <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">
            Mô tả ngắn
          </label>
          <textarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Mục đích hoặc đối tượng khán giả của buổi thuyết trình..."
            className="input-mobile-safe w-full rounded-xl border border-gray-300 px-3 py-2 text-sm focus:border-black focus:outline-none focus:ring-1 focus:ring-black"
          />
        </div>

        <div>
          <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">
            Tỷ lệ khung hình
          </label>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setAspectRatio("16:9")}
              className={`touch-target-row rounded-xl border p-3 text-center transition-all motion-reduce:transition-none ${
                aspectRatio === "16:9"
                  ? "border-black bg-black text-white"
                  : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
              }`}
            >
              <div className="text-xs font-bold">16:9 Màn hình rộng</div>
              <div className="text-[10px] opacity-70 mt-0.5">Tiêu chuẩn hiện đại</div>
            </button>

            <button
              type="button"
              onClick={() => setAspectRatio("4:3")}
              className={`touch-target-row rounded-xl border p-3 text-center transition-all motion-reduce:transition-none ${
                aspectRatio === "4:3"
                  ? "border-black bg-black text-white"
                  : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
              }`}
            >
              <div className="text-xs font-bold">4:3 Truyền thống</div>
              <div className="text-[10px] opacity-70 mt-0.5">Máy chiếu phòng họp</div>
            </button>
          </div>
        </div>

        <div className="flex flex-col-reverse gap-2 border-t pt-3 sm:flex-row sm:items-center sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            className="touch-target-row w-full rounded-xl border border-gray-300 px-4 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 sm:w-auto md:min-h-0"
          >
            Huỷ
          </button>
          <button
            type="submit"
            disabled={createDeck.isPending}
            className="touch-target-row w-full rounded-xl bg-black px-4 py-2 text-xs font-semibold text-white shadow hover:bg-gray-800 disabled:opacity-50 sm:w-auto md:min-h-0"
          >
            {createDeck.isPending ? "Đang tạo..." : "Tạo và Bắt đầu thiết kế"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
