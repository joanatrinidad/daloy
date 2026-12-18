import { useState } from 'react'
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  closestCorners,
  pointerWithin,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import QuickAdd from './QuickAdd'
import { Avatar, CommentIcon, DueChip, Label, PriorityIcon, TypeIcon, nameFor, statusLabel } from './ui'

// Phones show one column at a time with status tabs above it; a card dropped on a tab moves there
const TAB = 'tab:'
const isTab = (id) => String(id).startsWith(TAB)

// Prefer whatever is under the pointer; fall back for keyboard drags or gaps.
// Hidden targets (the other layout's tabs/columns) have empty rects, so skip them.
const collisionDetection = (args) => {
  const droppableContainers = args.droppableContainers.filter((c) => {
    const r = args.droppableRects.get(c.id)
    return r && r.width > 0 && r.height > 0
  })
  const visible = { ...args, droppableContainers }
  const hits = pointerWithin(visible)
  return hits.length ? hits : closestCorners(visible)
}

function StatusTab({ column, count, active, onSelect }) {
  const { setNodeRef, isOver } = useDroppable({ id: TAB + column.id })
  return (
    <button
      ref={setNodeRef}
      type="button"
      role="tab"
      aria-selected={active}
      aria-controls={`col-${column.id}`}
      className={`status-tab status-${column.id}${active ? ' on' : ''}${isOver ? ' over' : ''}`}
      onClick={onSelect}
    >
      <span className="st-name">{statusLabel(column.id)}</span>
      <span className="st-count">
        <span className="status-dot" aria-hidden="true" />
        {count}
      </span>
    </button>
  )
}

// Hidden until the card is hovered/focused; first click arms, second click deletes
function DeleteButton({ card, onDelete }) {
  const [armed, setArmed] = useState(false)
  // Keep clicks/keys on this button from opening the card or starting a drag
  const stop = (e) => e.stopPropagation()
  return (
    <button
      type="button"
      className={`card-delete${armed ? ' armed' : ''}`}
      aria-label={armed ? `Kumpirmahing burahin ang ${card.key}` : `Burahin ang ${card.key}`}
      title={armed ? 'I-click muli para burahin' : 'Burahin'}
      onPointerDown={stop}
      onKeyDown={stop}
      onMouseLeave={() => setArmed(false)}
      onBlur={() => setArmed(false)}
      onClick={(e) => {
        e.stopPropagation()
        if (armed) onDelete(card.id)
        else setArmed(true)
      }}
    >
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
        <path
          d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.2c.1.7.6 1.3 1.4 1.3h3c.8 0 1.3-.6 1.4-1.3l.6-8.2M7 7v4.5M9 7v4.5"
          stroke="currentColor"
          strokeWidth="1.6"
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      {armed && <span>Burahin?</span>}
    </button>
  )
}

// assigneeName: what to call the card's assignee ('' for nobody)
function CardView({ card, assigneeName = '', className = '', onDelete, ...rest }) {
  return (
    <li className={`card ${className}`} {...rest}>
      <p className="card-title">{card.title}</p>
      {card.description && <p className="card-desc">{card.description}</p>}
      {card.labels.length > 0 && (
        <div className="labels">
          {card.labels.map((l) => (
            <Label key={l} text={l} />
          ))}
        </div>
      )}
      <div className="card-foot">
        <TypeIcon type={card.type} />
        <span className={`key${card.status === 'done' ? ' done' : ''}`}>{card.key}</span>
        <DueChip date={card.dueDate} done={card.status === 'done'} />
        {card.commentCount > 0 && (
          <span className="comment-count" title={`${card.commentCount} komento`}>
            <CommentIcon size={13} />
            {card.commentCount}
          </span>
        )}
        <span className="spacer" />
        <span className="card-meta">
          <PriorityIcon priority={card.priority} />
          <Avatar name={assigneeName} />
        </span>
        {onDelete && <DeleteButton card={card} onDelete={onDelete} />}
      </div>
    </li>
  )
}

function SortableCard({ card, assigneeName, onOpen, onDelete }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: card.id,
  })
  return (
    <CardView
      card={card}
      assigneeName={assigneeName}
      onDelete={onDelete}
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={isDragging ? 'dragging' : ''}
      {...attributes}
      {...listeners}
      aria-label={`${card.key} ${card.title}.${card.commentCount > 0 ? ` ${card.commentCount} komento.` : ''} Pindutin ang Enter para buksan, Space para ilipat.`}
      onClick={() => onOpen(card.id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          onOpen(card.id)
          return
        }
        listeners?.onKeyDown?.(e)
      }}
    />
  )
}

function Column({ column, cards, total, filtered, dispatch, onOpen, decor, people, onInvite, shown }) {
  const { setNodeRef, isOver } = useDroppable({ id: column.id })
  return (
    <section
      ref={setNodeRef}
      id={`col-${column.id}`}
      className={`column status-${column.id}${isOver ? ' over' : ''}${shown ? ' shown' : ''}`}
      aria-label={statusLabel(column.id)}
    >
      <h2>
        <span className="status-dot" aria-hidden="true" />
        <span className="col-name">{statusLabel(column.id)}</span>
        <span className="count">{filtered ? `${cards.length} sa ${total}` : total}</span>
      </h2>
      <SortableContext items={cards.map((c) => c.id)} strategy={verticalListSortingStrategy}>
        <ul className="cards">
          {cards.map((card) => (
            <SortableCard
              key={card.id}
              card={card}
              assigneeName={nameFor(people, card.assignee)}
              onOpen={onOpen}
              onDelete={(id) => dispatch({ type: 'DELETE_CARD', id })}
            />
          ))}
          {cards.length === 0 && <li className="empty-col">{decor.empty}</li>}
        </ul>
      </SortableContext>
      <QuickAdd
        people={people}
        onInvite={onInvite}
        onAdd={(fields) => dispatch({ type: 'ADD_CARD', columnId: column.id, fields })}
      />
    </section>
  )
}

// people: who cards can be assigned to (the project's members).
// onInvite(email): invites someone new; left out when the user can't.
export default function Board({ project, matches, filtered, dispatch, onOpen, decor, people, onInvite }) {
  const [activeId, setActiveId] = useState(null)
  // Phones only: which column is on screen
  const [shownCol, setShownCol] = useState('todo')

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    // Touch: press and hold to drag, so a quick swipe still scrolls the page and board
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space'] },
    }),
  )

  const withStatus = (id, status) => ({ ...project.cards[id], status })

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collisionDetection}
      onDragStart={({ active }) => setActiveId(active.id)}
      onDragOver={({ active, over }) => {
        // Tabs only take a card on drop, so it doesn't vanish from the column mid-drag
        if (over && !isTab(over.id)) dispatch({ type: 'MOVE_OVER', activeId: active.id, overId: over.id })
      }}
      onDragEnd={({ active, over }) => {
        setActiveId(null)
        if (over && isTab(over.id)) dispatch({ type: 'MOVE_OVER', activeId: active.id, overId: String(over.id).slice(TAB.length) })
        else if (over) dispatch({ type: 'REORDER', activeId: active.id, overId: over.id })
        // Saves the final order to the server, including column changes made mid-drag
        dispatch({ type: 'DRAG_END' })
      }}
      onDragCancel={() => {
        setActiveId(null)
        // A card may already have changed column mid-drag, so save that too
        dispatch({ type: 'DRAG_END' })
      }}
    >
      <div className="status-tabs" role="tablist" aria-label="Katayuan">
        {project.columns.map((col) => (
          <StatusTab
            key={col.id}
            column={col}
            count={filtered ? col.cardIds.filter((id) => matches(withStatus(id, col.id))).length : col.cardIds.length}
            active={shownCol === col.id}
            onSelect={() => setShownCol(col.id)}
          />
        ))}
      </div>
      <div className="board">
        {project.columns.map((col) => {
          const cards = col.cardIds.map((id) => withStatus(id, col.id)).filter(matches)
          return (
            <Column
              key={col.id}
              column={col}
              cards={cards}
              total={col.cardIds.length}
              filtered={filtered}
              dispatch={dispatch}
              onOpen={onOpen}
              decor={decor}
              people={people}
              onInvite={onInvite}
              shown={shownCol === col.id}
            />
          )
        })}
      </div>
      <DragOverlay>
        {activeId && project.cards[activeId] ? (
          <CardView
            card={{ ...project.cards[activeId], status: null }}
            assigneeName={nameFor(people, project.cards[activeId].assignee)}
            className="overlay"
          />
        ) : null}
      </DragOverlay>
    </DndContext>
  )
}
