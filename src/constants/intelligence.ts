// ============================================================================
// INTELLIGENCE VISUALIZATION — Constants & Visual Config
// ============================================================================

import type {
  IntelligenceLayer,
  LayerConfig,
  VisibilityPreset,
  IntelligenceEntityType,
  IntelligenceRelationType,
} from '@/types/intelligence'
import { tr } from '@/i18n/lazy'
import { PO_LAYER_COLOR, PO_ENTITY_COLOR } from './graphPalette'

// ============================================================================
// LAYER CONFIGURATION
// ============================================================================

export const LAYERS: Record<IntelligenceLayer, LayerConfig> = {
  code: {
    id: 'code',
    get label() {
      return tr('intelConfig.layer.code.label')
    },
    get description() {
      return tr('intelConfig.layer.code.description')
    },
    color: PO_LAYER_COLOR.code,
    enabled: true,
    zIndex: 2,
  },
  pm: {
    id: 'pm',
    get label() {
      return tr('intelConfig.layer.pm.label')
    },
    get description() {
      return tr('intelConfig.layer.pm.description')
    },
    color: PO_LAYER_COLOR.pm,
    enabled: false,
    zIndex: 3,
  },
  knowledge: {
    id: 'knowledge',
    get label() {
      return tr('intelConfig.layer.knowledge.label')
    },
    get description() {
      return tr('intelConfig.layer.knowledge.description')
    },
    color: PO_LAYER_COLOR.knowledge,
    enabled: true,
    zIndex: 4,
  },
  fabric: {
    id: 'fabric',
    get label() {
      return tr('intelConfig.layer.fabric.label')
    },
    get description() {
      return tr('intelConfig.layer.fabric.description')
    },
    color: PO_LAYER_COLOR.fabric,
    enabled: true,
    zIndex: 1,
  },
  neural: {
    id: 'neural',
    get label() {
      return tr('intelConfig.layer.neural.label')
    },
    get description() {
      return tr('intelConfig.layer.neural.description')
    },
    color: PO_LAYER_COLOR.neural,
    enabled: false,
    zIndex: 5,
  },
  skills: {
    id: 'skills',
    get label() {
      return tr('intelConfig.layer.skills.label')
    },
    get description() {
      return tr('intelConfig.layer.skills.description')
    },
    color: PO_LAYER_COLOR.skills,
    enabled: false,
    zIndex: 7,
  },
  behavioral: {
    id: 'behavioral',
    get label() {
      return tr('intelConfig.layer.behavioral.label')
    },
    get description() {
      return tr('intelConfig.layer.behavioral.description')
    },
    color: PO_LAYER_COLOR.behavioral,
    enabled: false,
    zIndex: 6,
  },
  chat: {
    id: 'chat',
    get label() {
      return tr('intelConfig.layer.chat.label')
    },
    get description() {
      return tr('intelConfig.layer.chat.description')
    },
    color: PO_LAYER_COLOR.chat,
    enabled: false,
    zIndex: 8,
  },
}

export const LAYER_ORDER: IntelligenceLayer[] = [
  'code', 'pm', 'knowledge', 'fabric', 'neural', 'skills', 'behavioral', 'chat',
]

// ============================================================================
// ENTITY COLORS (from note edb565a7)
// ============================================================================

/** Entity colours: derived from the palette (constants/graphPalette.ts), the only place to change them. */
export const ENTITY_COLORS: Record<IntelligenceEntityType, string> = PO_ENTITY_COLOR

// ============================================================================
// RELATION EDGE STYLES (from notes 1c96e215 & edb565a7)
// ============================================================================

export const EDGE_STYLES: Record<IntelligenceRelationType, {
  color: string
  strokeWidth: number
  strokeDasharray?: string
  animated?: boolean
}> = {
  IMPORTS:    { color: '#94A3B8', strokeWidth: 1.5 },
  CALLS:      { color: '#9CA3AF', strokeWidth: 1, strokeDasharray: '5 3' },
  EXTENDS:    { color: '#1E40AF', strokeWidth: 2 },
  IMPLEMENTS: { color: '#4338CA', strokeWidth: 1.5, strokeDasharray: '8 3 2 3' },
  TOUCHES:    { color: '#86EFAC', strokeWidth: 0.5, strokeDasharray: '4 4' },
  CO_CHANGED: { color: '#FED7AA', strokeWidth: 1 },
  CO_CHANGED_TRANSITIVE: { color: '#FDBA74', strokeWidth: 0.8, strokeDasharray: '4 2' },
  AFFECTS:    { color: '#A855F7', strokeWidth: 2.5 },
  LINKED_TO:  { color: '#9CA3AF', strokeWidth: 1 },
  SYNAPSE:    { color: '#22D3EE', strokeWidth: 1.5, animated: true },
  HAS_MEMBER: { color: '#F9A8D4', strokeWidth: 1 },
  CONTAINS:   { color: '#10B981', strokeWidth: 1 },
  DEPENDS_ON: { color: '#F59E0B', strokeWidth: 1.5, strokeDasharray: '6 3' },
  INFORMED_BY:{ color: '#8B5CF6', strokeWidth: 1, strokeDasharray: '4 4' },
  HAS_STATE:  { color: '#F97316', strokeWidth: 1.5 },
  TRANSITION: { color: '#EA580C', strokeWidth: 2, animated: true },
  BELONGS_TO_SKILL: { color: '#FB923C', strokeWidth: 1, strokeDasharray: '6 3' },
  INCLUDES_ENTITY:  { color: '#E879F9', strokeWidth: 1, strokeDasharray: '4 3' },
  // PM layer
  HAS_CONSTRAINT:    { color: '#DC2626', strokeWidth: 1, strokeDasharray: '4 3' },
  CONSTRAINED_BY:    { color: '#DC2626', strokeWidth: 1, strokeDasharray: '4 3' },
  HAS_DECISION:      { color: '#8B5CF6', strokeWidth: 1.5 },
  HAS_FEATURE_GRAPH: { color: '#E879F9', strokeWidth: 1.5, strokeDasharray: '6 3' },
  HAS_TASK:          { color: '#10B981', strokeWidth: 1.5 },
  HAS_STEP:          { color: '#BBF7D0', strokeWidth: 1 },
  TARGETS_MILESTONE: { color: '#F59E0B', strokeWidth: 1.5, strokeDasharray: '6 3' },
  LINKED_TO_TASK:    { color: '#84CC16', strokeWidth: 1, strokeDasharray: '4 4' },
  LINKED_TO_PLAN:    { color: '#84CC16', strokeWidth: 1, strokeDasharray: '4 4' },
  RESOLVED_BY:       { color: '#84CC16', strokeWidth: 1, strokeDasharray: '4 4' },
  RESULTED_IN:       { color: '#84CC16', strokeWidth: 1, strokeDasharray: '4 4' },
  // Chat layer
  DISCUSSED:         { color: '#6366F1', strokeWidth: 1, strokeDasharray: '3 3' },
  SPAWNED_BY:        { color: '#6366F1', strokeWidth: 1.5 },
}

// ============================================================================
// NODE BASE SIZES (from note 1c96e215)
// ============================================================================

export const NODE_SIZES: Record<IntelligenceEntityType, { width: number; height: number }> = {
  file:       { width: 40, height: 40 },
  function:   { width: 20, height: 20 },
  struct:     { width: 32, height: 32 },
  trait:      { width: 28, height: 28 },
  enum:       { width: 24, height: 24 },
  plan:       { width: 80, height: 40 },
  task:       { width: 48, height: 48 },
  step:       { width: 16, height: 16 },
  milestone:  { width: 36, height: 36 },
  release:    { width: 32, height: 32 },
  commit:     { width: 20, height: 20 },
  note:       { width: 32, height: 32 },
  decision:   { width: 40, height: 40 },
  constraint: { width: 24, height: 48 },
  skill:      { width: 56, height: 56 },
  protocol:       { width: 64, height: 40 },
  protocol_state: { width: 32, height: 32 },
  chat_session:   { width: 48, height: 48 },
  feature_graph:  { width: 56, height: 40 },
}

// ============================================================================
// VISIBILITY PRESETS (from note 5eaba2df)
// ============================================================================

export const VISIBILITY_PRESETS: VisibilityPreset[] = [
  {
    id: 'code_only',
    get label() {
      return tr('intelConfig.preset.code_only.label')
    },
    get description() {
      return tr('intelConfig.preset.code_only.description')
    },
    layers: ['code', 'fabric'],
    icon: 'Code2',
  },
  {
    id: 'knowledge_overlay',
    get label() {
      return tr('intelConfig.preset.knowledge_overlay.label')
    },
    get description() {
      return tr('intelConfig.preset.knowledge_overlay.description')
    },
    layers: ['code', 'knowledge', 'fabric'],
    icon: 'BookOpen',
  },
  {
    id: 'neural_view',
    get label() {
      return tr('intelConfig.preset.neural_view.label')
    },
    get description() {
      return tr('intelConfig.preset.neural_view.description')
    },
    layers: ['knowledge', 'neural', 'skills', 'behavioral'],
    icon: 'Brain',
  },
  {
    id: 'pm_view',
    get label() {
      return tr('intelConfig.preset.pm_view.label')
    },
    get description() {
      return tr('intelConfig.preset.pm_view.description')
    },
    layers: ['pm'],
    icon: 'KanbanSquare',
  },
  {
    id: 'impact_mode',
    get label() {
      return tr('intelConfig.preset.impact_mode.label')
    },
    get description() {
      return tr('intelConfig.preset.impact_mode.description')
    },
    layers: ['code', 'knowledge', 'fabric'],
    icon: 'Zap',
  },
  {
    id: 'behavioral_view',
    get label() {
      return tr('intelConfig.preset.behavioral_view.label')
    },
    get description() {
      return tr('intelConfig.preset.behavioral_view.description')
    },
    layers: ['behavioral', 'skills', 'knowledge', 'neural'],
    icon: 'Workflow',
  },
  {
    id: 'full_stack',
    get label() {
      return tr('intelConfig.preset.full_stack.label')
    },
    get description() {
      return tr('intelConfig.preset.full_stack.description')
    },
    layers: ['code', 'pm', 'knowledge', 'fabric', 'neural', 'skills', 'behavioral', 'chat'],
    icon: 'Layers',
  },
]

// ============================================================================
// ANIMATION CONFIG (from note 5eaba2df)
// ============================================================================

export const ANIMATION = {
  // Durations (ms)
  HOVER_IN: 150,
  HOVER_OUT: 150,
  SELECT: 200,
  CREATE: 400,
  DELETE: 300,
  PULSE: 600,
  LAYER_IN: 900,
  LAYER_OUT: 650,
  LAYER_CROSSFADE: 500,

  // Budgets
  MAX_VISIBLE_EDGES: 2000,
  MAX_VISIBLE_LAYERS: 3,
  DENSITY_LOD_THRESHOLD: 0.0005,

  // Focus depth
  FOCUS_OPACITY: [1.0, 0.8, 0.4, 0.15] as const,
  FOCUS_SCALE: [1.0, 0.9, 0.7, 0.5] as const,
} as const

// ============================================================================
// EDGE PRIORITY (for budget culling — from note 5eaba2df §2.4 Rule 3)
// ============================================================================

export const EDGE_RENDER_PRIORITY: IntelligenceRelationType[] = [
  'AFFECTS',
  'IMPORTS',
  'EXTENDS',
  'IMPLEMENTS',
  'CALLS',
  'LINKED_TO',
  'HAS_MEMBER',
  'SYNAPSE',
  'CO_CHANGED',
  'CONTAINS',
  'DEPENDS_ON',
  'INFORMED_BY',
  'TRANSITION',
  'HAS_STATE',
  'BELONGS_TO_SKILL',
  'HAS_CONSTRAINT',
  'CONSTRAINED_BY',
  'HAS_DECISION',
  'HAS_FEATURE_GRAPH',
  'HAS_TASK',
  'HAS_STEP',
  'TARGETS_MILESTONE',
  'LINKED_TO_TASK',
  'LINKED_TO_PLAN',
  'RESOLVED_BY',
  'RESULTED_IN',
  'SPAWNED_BY',
  'TOUCHES',
  'DISCUSSED',
]

// ============================================================================
// PROJECT COLORS — 12-color palette for differentiating projects in workspace graph
// ============================================================================

export const PROJECT_COLORS: string[] = [
  '#3B82F6', // blue
  '#10B981', // emerald
  '#F59E0B', // amber
  '#EF4444', // red
  '#8B5CF6', // violet
  '#EC4899', // pink
  '#06B6D4', // cyan
  '#F97316', // orange
  '#84CC16', // lime
  '#14B8A6', // teal
  '#A855F7', // purple
  '#6366F1', // indigo
]
