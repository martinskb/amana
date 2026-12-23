/** O nome do negócio pintado como letreiro de barco do Pará: letra gorda em duas cores, sombra e faixa do casco. */
export default function Letreiro({ children }: { children: string }) {
  if (!children.trim()) return null; // negócio ainda sem nome: sem faixa solta
  return (
    <h1 className={`letreiro${children.length > 20 ? ' comprido' : ''}`}>
      <span>{children}</span>
    </h1>
  );
}
