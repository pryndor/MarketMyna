import { createContext, useContext, type PointerEvent } from 'react'

/** What a card on a CardBoard can do; CardHeader shows the controls. */
export type BoardItemControls = {
  wide: boolean
  expanded: boolean
  /** Pointer handlers for the grip in the card header (drag to move). */
  grip: {
    onPointerDown: (e: PointerEvent<HTMLElement>) => void
    onPointerMove: (e: PointerEvent<HTMLElement>) => void
    onPointerUp: () => void
    onPointerCancel: () => void
  }
  toggleWide: () => void
  toggleExpand: () => void
  /** When the card last loaded its data (mount or Refresh), ms since epoch. */
  loadedAt: number
  /** Load the card again (remounts it, so it fetches fresh data). */
  refresh: () => void
  /** A card of settings (nothing to load): no freshness dot, no Refresh. */
  noRefresh?: boolean
  /** Take the card off the board ("Hidden cards" on the board brings it back). */
  hide: () => void
  /** A card the user made: opens its builder (Edit card). */
  edit?: () => void
  /** The card's slot on the page (export and copy read what it shows). */
  element: () => HTMLElement | null
  /** A CardHeader on this card shows the controls; without one the board
   * shows its own small control bar on the card's corner. */
  claimHeader: () => () => void
}

export const BoardItemContext = createContext<BoardItemControls | null>(null)

/** The controls of the board item this card sits in, or null off a board. */
export function useBoardItem() {
  return useContext(BoardItemContext)
}
