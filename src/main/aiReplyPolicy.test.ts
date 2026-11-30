import test from 'node:test'
import assert from 'node:assert/strict'
import { anthropicReplyBudget, classifyAnthropicReply } from './aiReplyPolicy.ts'
test('Sonnet gets room for thinking and a response with a bounded retry',()=>{
 assert.deepEqual(anthropicReplyBudget('claude-sonnet-5-5'),{max_tokens:8192,output_config:{effort:'medium'}})
 assert.equal(anthropicReplyBudget('claude-sonnet-5-5',true).max_tokens,16384)
 assert.equal(anthropicReplyBudget('claude-sonnet-4-5').output_config,undefined)
})
test('thinking-only or blank responses are not successful completion',()=>{
 assert.equal(classifyAnthropicReply({stop_reason:'end_turn',content:[{type:'thinking'}]}).kind,'empty')
 assert.equal(classifyAnthropicReply({stop_reason:'end_turn',content:[{type:'text',text:'  '}]}).kind,'empty')
})
test('truncated answers and write tool calls must not execute before retry',()=>{
 assert.equal(classifyAnthropicReply({stop_reason:'max_tokens',content:[{type:'tool_use'}]}).kind,'truncated')
 assert.equal(classifyAnthropicReply({stop_reason:'max_tokens',content:[{type:'text',text:'You spent $4'}]}).kind,'truncated')
 assert.throws(()=>classifyAnthropicReply({stop_reason:'end_turn',content:[{type:'tool_use'}]}),/incomplete/)
})
test('responses distinguish final text, tools, pauses and refusals',()=>{
 assert.equal(classifyAnthropicReply({stop_reason:'end_turn',content:[{type:'thinking'},{type:'text',text:'$5.60'}]}).text,'$5.60')
 assert.equal(classifyAnthropicReply({stop_reason:'tool_use',content:[{type:'tool_use'}]}).kind,'tools')
 assert.equal(classifyAnthropicReply({stop_reason:'pause_turn',content:[]}).kind,'paused')
 assert.equal(classifyAnthropicReply({stop_reason:'refusal',content:[]}).kind,'refusal')
})
