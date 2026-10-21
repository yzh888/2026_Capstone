const EXAMPLE_QUERIES = Object.freeze([
  {
    code: 'plumbing',
    label: 'Water leak or plumbing',
    query: 'Water is leaking under my kitchen sink.',
  },
  {
    code: 'electrical',
    label: 'Electrical or power problem',
    query: 'The lights in my room keep flickering.',
  },
  {
    code: 'cleaning',
    label: 'Home or office cleaning',
    query: 'My office needs a thorough clean.',
  },
]);

const GREETING = /^(?:(?:hi|hello|hey|hiya|howdy|good\s+(?:morning|afternoon|evening)|你好|您好|嗨)[\s,!?.]*)+$/iu;
const SMALL_TALK = /^(?:how\s+are\s+you|what(?:'s|\s+is)\s+up)[\s,!?.]*$/iu;
const OFF_TOPIC = /^(?:(?:what(?:'s| is)|tell me|show me|give me|can you)\s+)?(?:the\s+)?(?:weather|forecast|a\s+joke|sports?\s+scores?|stock\s+prices?|a\s+recipe|my\s+homework)(?:\s+(?:today|tomorrow|please|in\s+\w+))*[\s,!?.]*$|^(?:今天天气怎么样|讲个笑话|股票价格|给我一个菜谱)[\s，。！？]*$/iu;
const UNCLEAR = /^(?:help(?:\s+me)?|something(?:\s+is)?\s+wrong(?:\s+at\s+home)?|i\s+(?:need|want)\s+help|not\s+sure|不知道|帮帮我)[\s,!?.]*$/iu;
const GENERAL_QUESTION = /^(?:who|what|when|where|why|how)\b|^tell\s+me\s+about\b/iu;
const SERVICE_HINT = /\b(?:plumb|leak|pipe|sink|water|drain|electric|light|socket|power|clean|dust|room|air\s*condition|lock|keys?|door|home|house|garage|garden|lawn|paint|moving|appliance|washing|fridge|repair|service|provider|hire|book)\w*\b|水管|漏水|电工|清洁|开锁|维修/iu;

function guideRequest(text) {
  const normalized = text.trim().replace(/\s+/g, ' ');

  if (GREETING.test(normalized) || SMALL_TALK.test(normalized)) {
    return {
      intent: 'greeting',
      messageCode: 'greeting',
      message: 'Hi! Tell me what you need help with, and I can help you find a local service.',
      suggestedQueries: EXAMPLE_QUERIES,
    };
  }

  if (
    OFF_TOPIC.test(normalized) ||
    (GENERAL_QUESTION.test(normalized) && !SERVICE_HINT.test(normalized))
  ) {
    return {
      intent: 'out_of_scope',
      messageCode: 'outOfScope',
      message: 'I can help you find local services, but I cannot answer that question here. Please describe a home or local-service problem.',
      suggestedQueries: EXAMPLE_QUERIES,
    };
  }

  if (
    UNCLEAR.test(normalized) ||
    (/^[\p{L}]+[.!?]?$/u.test(normalized) && !SERVICE_HINT.test(normalized))
  ) {
    return {
      intent: 'needs_detail',
      messageCode: 'needsDetail',
      message: 'What kind of problem do you need help with? Please add one detail or choose an example.',
      suggestedQueries: EXAMPLE_QUERIES,
    };
  }

  return {
    intent: 'service_request',
    messageCode: null,
    message: null,
    suggestedQueries: [],
  };
}

module.exports = { guideRequest };
