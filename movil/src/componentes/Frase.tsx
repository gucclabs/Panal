/**
 * Un título de la casa: en blanco, y en miel y cursiva la palabra que importa.
 *
 * Esa palabra va entre asteriscos en el archivo de cada idioma («Tu *saldo*»),
 * porque en cada uno es otra y está en otro sitio. Un título sin asteriscos
 * sale entero en blanco.
 *
 * Una sola palabra no se parte en dos líneas. En chino, que no lleva espacios,
 * el corte caía a veces en medio de ella («圣 / 诞»).
 */
export default function Frase({ texto }: { texto: string }): React.ReactElement {
  return (
    <>
      {texto.split('*').map((trozo, i) =>
        i % 2 === 1 ? (
          <em key={i} className={`acento ${trozo.length <= 12 && !trozo.includes(' ') ? 'whitespace-nowrap' : ''}`}>
            {trozo}
          </em>
        ) : (
          trozo
        ),
      )}
    </>
  );
}
