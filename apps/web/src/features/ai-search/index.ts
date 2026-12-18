// Public surface of the ai-search feature for other features. Import from '@/features/ai-search'.
export { AskAiPanel, type AskAiNotice, type AskAiPanelProps } from './components/AskAiPanel';
// For the catalog's message after onFallback: "The AI service is busy right now, so ...".
export { describeAiNotice } from './interpret';
