import React from 'react';
import { ChevronDown, Image } from 'lucide-react';

/** The trader's own pictures of a setup. The names of the ready-made ones have no picture of their own. */
const isOwn = (picture: string) => /^(?:data:image\/|https?:\/\/)/i.test(picture);

export const SystemPictures: React.FC<{ pictures: string[] }> = ({ pictures }) => {
  const own = pictures.filter(isOwn);
  if (own.length === 0) return null;
  return (
    <details className="fold system-pictures">
      <summary><Image className="w-4 h-4" /><span>Example pictures</span><ChevronDown className="w-4 h-4" /></summary>
      <div>
        {own.map((picture, i) => <img key={i} src={picture} alt={`Picture ${i + 1}`} loading="lazy" referrerPolicy="no-referrer" />)}
      </div>
    </details>
  );
};
