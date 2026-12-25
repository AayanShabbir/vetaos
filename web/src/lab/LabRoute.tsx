import { lazy, type ComponentType } from 'react';
import { Link, useParams } from 'react-router-dom';

// Prototypes. A folder with a default export in index.tsx gets the page /lab/<folder>.
const PAGES = Object.fromEntries(
  Object.entries(import.meta.glob<{ default: ComponentType }>('./*/index.tsx')).map(([path, load]) => [
    path.split('/')[1],
    lazy(load),
  ]),
);

export default function LabRoute() {
  const { name = '' } = useParams();
  const Page = Object.hasOwn(PAGES, name) ? PAGES[name] : null;
  if (Page) return <Page />;
  return (
    <main>
      <h1>Lab</h1>
      <ul>
        {Object.keys(PAGES).map((key) => (
          <li key={key}>
            <Link to={`/lab/${key}`}>{key}</Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
