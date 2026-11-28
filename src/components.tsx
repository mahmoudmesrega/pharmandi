import React, { ReactNode } from 'react';

export function FileCard({ children, lang, dir }: { children: ReactNode; lang: string; dir: string }) {
  return (
    <div className="fc-page">
      <main className="fc-card" lang={lang} dir={dir}>
        {children}
      </main>
    </div>
  );
}

export function Header({ title, fact, intro }: { title: string; fact: string; factKnown?: boolean; intro: string }) {
  return (
    <header className="fc-header">
      <h1 className="fc-title">{title}</h1>
      <p className="fc-fact">{fact}</p>
      <p className="fc-intro">{intro}</p>
    </header>
  );
}

export function Photos({ label, items }: { label: string; items: { src: string; alt: string }[] }) {
  return (
    <figure className="fc-photos" aria-label={label}>
      {items.map((it, i) => (
        <img key={i} src={it.src} alt={it.alt} loading="lazy" />
      ))}
    </figure>
  );
}

export function Caption({ children }: { children: ReactNode }) {
  return <p className="fc-caption">{children}</p>;
}

export function Callout({ title, children }: { title: string; children: ReactNode }) {
  return (
    <aside className="fc-callout">
      <strong className="fc-callout-title">{title}</strong>
      <p>{children}</p>
    </aside>
  );
}

export function TextField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <input
      type="search"
      className="fc-textfield"
      placeholder={label}
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

export function Closing({ children }: { children: ReactNode }) {
  return <footer className="fc-closing">{children}</footer>;
}
