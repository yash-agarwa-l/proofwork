const BOT_PATTERNS = [
  // crawlers and link scanners
  /bot\b/i, /crawl/i, /spider/i, /slurp/i, /scan/i, /safelinks/i, /protection\.outlook/i, /barracuda/i, /proofpoint/i, /mimecast/i,
  /symantec/i, /trendmicro/i, /sophos/i, /fireeye/i, /urlscan/i, /virustotal/i, /checker/i, /monitor/i, /uptime/i, /pingdom/i,
  // image proxies and preview fetchers
  /googleimageproxy/i, /ggpht\.com/i, /google-read-aloud/i, /googlebot/i, /apis-google/i, /feedfetcher/i, /yahoomailproxy/i,
  /facebookexternalhit/i, /facebot/i, /twitterbot/i, /linkedinbot/i, /slackbot/i, /slack-imgproxy/i, /discordbot/i, /telegrambot/i,
  /whatsapp/i, /skypeuripreview/i, /embedly/i, /quora link preview/i, /pinterest/i, /redditbot/i, /iframely/i, /preview/i,
  // command line and libraries
  /\bcurl\//i, /wget/i, /httpie/i, /python-requests/i, /python-urllib/i, /aiohttp/i, /httpx/i, /go-http-client/i, /java\//i,
  /okhttp/i, /axios/i, /node-fetch/i, /undici/i, /libwww/i, /\bperl\b/i, /\bphp\//i, /ruby/i, /postmanruntime/i, /insomnia/i,
  // headless browsers and automation
  /headless/i, /phantomjs/i, /puppeteer/i, /playwright/i, /selenium/i, /webdriver/i, /lighthouse/i, /chrome-lighthouse/i, /pagespeed/i,
];

/** True for crawlers, link scanners, preview fetchers, command line tools, headless browsers and empty user agents. */
export function isBotUserAgent(ua: string | null | undefined): boolean {
  const s = (ua ?? "").trim();
  if (s.length < 10) return true;
  return BOT_PATTERNS.some((re) => re.test(s));
}
