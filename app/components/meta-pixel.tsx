"use client"

import { Suspense, useEffect } from "react"
import Script from "next/script"
import { usePathname, useSearchParams } from "next/navigation"
import { ANALYTICS_ENABLED } from "@/lib/analytics"
import { landingUrl } from "@/lib/landing"
import { META_PIXEL_ID, pageView } from "@/lib/metaPixel"

// disablePushState: PageViewTracker sends route changes, so fbevents must not send them too.
// allowDuplicatePageViews: without it fbevents drops every PageView after the first.
// autoConfig false: stops fbevents from collecting button clicks and page metadata on its own.
const SNIPPET = `!function(f,b,e,v,n,t,s)
{if(f.fbq)return;n=f.fbq=function(){n.callMethod?
n.callMethod.apply(n,arguments):n.queue.push(arguments)};
if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
n.queue=[];t=b.createElement(e);t.async=!0;
t.src=v;s=b.getElementsByTagName(e)[0];
s.parentNode.insertBefore(t,s)}(window,document,'script',
'https://connect.facebook.net/en_US/fbevents.js');
fbq.disablePushState=true;
fbq.allowDuplicatePageViews=true;
fbq('set','autoConfig',false,${JSON.stringify(META_PIXEL_ID)});
fbq('init',${JSON.stringify(META_PIXEL_ID)});`

let lastUrl = ""

function PageViewTracker() {
  const url = `${usePathname()}?${useSearchParams()}`
  useEffect(() => {
    landingUrl()
    // Strict mode runs effects twice.
    if (url === lastUrl) return
    lastUrl = url
    pageView()
  }, [url])
  return null
}

export default function MetaPixel() {
  return (
    <>
      {ANALYTICS_ENABLED && (
        <>
          {/* beforeInteractive: fbq must exist before the form's first effects fire events. */}
          <Script id="meta-pixel" strategy="beforeInteractive" dangerouslySetInnerHTML={{ __html: SNIPPET }} />
          {/* Raw HTML: a JSX <img> makes React preload it, sending a duplicate PageView with JS on. */}
          <noscript
            dangerouslySetInnerHTML={{
              __html: `<img height="1" width="1" style="display:none" alt="" src="https://www.facebook.com/tr?id=${encodeURIComponent(META_PIXEL_ID)}&ev=PageView&noscript=1" />`
            }}
          />
        </>
      )}
      <Suspense fallback={null}>
        <PageViewTracker />
      </Suspense>
    </>
  )
}
