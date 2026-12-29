import beach800 from './pictures/beach-800.webp';
import beach1200 from './pictures/beach-1200.webp';
import beach1600 from './pictures/beach-1600.webp';
import beach2400 from './pictures/beach-2400.webp';
import city800 from './pictures/city-800.webp';
import city1200 from './pictures/city-1200.webp';
import city1600 from './pictures/city-1600.webp';
import mountain800 from './pictures/mountain-800.webp';
import mountain1200 from './pictures/mountain-1200.webp';
import mountain1600 from './pictures/mountain-1600.webp';
import sea800 from './pictures/sea-800.webp';
import sea1200 from './pictures/sea-1200.webp';
import sea1600 from './pictures/sea-1600.webp';
import temples800 from './pictures/temples-800.webp';
import temples1200 from './pictures/temples-1200.webp';
import temples1600 from './pictures/temples-1600.webp';
import { classes } from './classes';

// THE PICTURES
// One photo for each kind of place. `focus` names the part that stays in view when a page cuts the photo into a flat
// strip. The licences ask for the name of the photographer, and the footer of the public pages shows it.
const scenes = {
  beach: {
    files: [beach800, beach1200, beach1600, beach2400],
    focus: 'object-[50%_3%]',
    credit: {
      place: 'Guyam Island, Siargao',
      author: 'Michael Angelo Luna',
      source: 'https://commons.wikimedia.org/wiki/File:Picturesque_Guyam_Island,_Siargao.jpg',
      licence: 'CC BY-SA 4.0',
      terms: 'https://creativecommons.org/licenses/by-sa/4.0/',
    },
  },
  sea: {
    files: [sea800, sea1200, sea1600],
    focus: 'object-[50%_72%]',
    credit: {
      place: 'Kayangan Lake, Coron',
      author: 'Lyndon Aguila',
      source: 'https://commons.wikimedia.org/wiki/File:Kayangan_Lake,_Coron_Island.jpg',
      licence: 'CC BY-SA 4.0',
      terms: 'https://creativecommons.org/licenses/by-sa/4.0/',
    },
  },
  mountain: {
    files: [mountain800, mountain1200, mountain1600],
    focus: 'object-[50%_38%]',
    credit: {
      place: 'Rice terraces of Batad',
      author: 'CEphoto, Uwe Aranas',
      source: 'https://commons.wikimedia.org/wiki/File:Banaue_Philippines_Batad-Rice-Terraces-04.jpg',
      licence: 'CC BY-SA 4.0',
      terms: 'https://creativecommons.org/licenses/by-sa/4.0/',
    },
  },
  city: {
    files: [city800, city1200, city1600],
    focus: 'object-[50%_68%]',
    credit: {
      place: 'Victoria Harbour, Hong Kong',
      author: 'Arne Müseler',
      source: 'https://commons.wikimedia.org/wiki/File:Duck_ling_ship_hong_kong.jpg',
      licence: 'CC BY-SA 3.0 DE',
      terms: 'https://creativecommons.org/licenses/by-sa/3.0/de/deed.en',
    },
  },
  temples: {
    files: [temples800, temples1200, temples1600],
    focus: 'object-[42%_39%]',
    credit: {
      place: 'Temples of Bagan',
      author: 'Anne Dirkse',
      source: 'https://commons.wikimedia.org/wiki/File:Hot_Air_Balloons_over_Bagan,_Myanmar.jpg',
      licence: 'CC BY-SA 3.0',
      terms: 'https://creativecommons.org/licenses/by-sa/3.0/',
    },
  },
} as const;

export type SceneName = keyof typeof scenes;

export const pictureCredits = Object.values(scenes).map(({ credit }) => credit);

// `sizes` says how wide the picture is on the page, so a phone loads a small file. `first` is for the picture at the top of
// a page, and every other one loads when somebody comes near it. Without `alt` the picture is only decoration.
export function Scene({ name, sizes, alt = '', first = false, className }: { name: SceneName; sizes: string; alt?: string; first?: boolean; className?: string }) {
  const { files, focus } = scenes[name];
  const [small] = files;
  return (
    // The image component of Next writes styles into the element, and the policy of the pages refuses those.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={small.src}
      srcSet={files.map(({ src, width }) => `${src} ${width}w`).join(', ')}
      sizes={sizes}
      width={small.width}
      height={small.height}
      alt={alt}
      loading={first ? 'eager' : 'lazy'}
      fetchPriority={first ? 'high' : undefined}
      className={classes('bg-sunken object-cover', focus, className)}
    />
  );
}
