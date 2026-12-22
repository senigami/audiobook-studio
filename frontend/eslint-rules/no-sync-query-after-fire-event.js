// Local rule (testing-standards R4): a fireEvent.* statement must not be followed
// directly by a synchronous getBy*/getAllBy* query. State updates after an event may
// be async; use findBy*/waitFor, or userEvent with an awaited query.
const isFireEvent = (stmt) =>
  stmt.type === 'ExpressionStatement' &&
  stmt.expression.type === 'CallExpression' &&
  stmt.expression.callee.type === 'MemberExpression' &&
  stmt.expression.callee.object.type === 'Identifier' &&
  stmt.expression.callee.object.name === 'fireEvent'

export default {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      syncQuery:
        'fireEvent is followed by a synchronous getBy* query. Use findBy*/waitFor (R4).',
    },
  },
  create(context) {
    const text = (n) => context.sourceCode.getText(n)
    const check = (body) => {
      for (let i = 0; i < body.length - 1; i++) {
        if (!isFireEvent(body[i])) continue
        const next = body[i + 1]
        const src = text(next)
        if (/\b(?:get|getAll)By\w+\(/.test(src) && !/\bawait\b|\bwaitFor\b/.test(src)) {
          context.report({ node: next, messageId: 'syncQuery' })
        }
      }
    }
    return {
      BlockStatement: (n) => check(n.body),
      SwitchCase: (n) => check(n.consequent),
    }
  },
}
