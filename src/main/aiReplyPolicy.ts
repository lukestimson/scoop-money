export function anthropicReplyBudget(model: string, retry = false): { max_tokens: number; output_config?: { effort: 'medium' } } {
  const adaptiveSonnet = /^claude-sonnet-5-5(?:-|$)/.test(model)
  return adaptiveSonnet
    ? { max_tokens: retry ? 16384 : 8192, output_config: { effort: 'medium' } }
    : { max_tokens: retry ? 8192 : 4096 }
}
export function classifyAnthropicReply(response: { stop_reason: string | null; content: Array<{ type: string; text?: string }> }): { kind: 'text' | 'tools' | 'empty' | 'truncated' | 'paused' | 'refusal' | 'context'; text: string } {
  const text = response.content.filter(block => block.type === 'text').map(block => block.text ?? '').join('\n').trim()
  if (response.stop_reason === 'max_tokens') return { kind: 'truncated', text }
  if (response.stop_reason === 'pause_turn') return { kind: 'paused', text }
  if (response.stop_reason === 'model_context_window_exceeded') return { kind: 'context', text }
  if (response.stop_reason === 'refusal') return { kind: 'refusal', text }
  if (response.content.some(block => block.type === 'tool_use')) {
    if (response.stop_reason !== 'tool_use') throw new Error('The AI returned an incomplete tool response. Please try again.')
    return { kind: 'tools', text }
  }
  return { kind: text ? 'text' : 'empty', text }
}
