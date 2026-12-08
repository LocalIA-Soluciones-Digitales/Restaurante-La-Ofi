// Ayuda contextual del panel: el botón «i» de la cabecera explica la pantalla en
// la que estás (qué es, cómo se usa y trucos). Una entrada por sección de
// SECCIONES (roles.ts); se elige por el prefijo más largo de la ruta.

export interface AyudaSeccion {
  /** Para qué sirve, en una o dos frases. */
  resumen: string;
  /** Cómo se usa, en el orden en que se hace. */
  pasos: string[];
  /** Trucos y cosas que conviene saber. */
  consejos?: string[];
  /** Significado de colores o iconos de la pantalla. */
  leyenda?: { color: string; texto: string }[];
}

export const AYUDA: Record<string, AyudaSeccion> = {
  "/admin": {
    resumen: "El servicio de un vistazo: lo que hay que atender ya, lo que está saliendo de cocina y barra y quién llega. Se actualiza solo cada 10 segundos.",
    pasos: [
      "Mira «Atender ya»: mesas que llaman, que piden la cuenta, con platos listos, ya pagadas o por limpiar. Cada fila tiene su botón para resolverla sin salir de aquí.",
      "«Cobrar» abre esa mesa en el Salón con la cuenta lista.",
      "«Pedidos en marcha» muestra cada comanda con su estado y los minutos que lleva; en rojo a partir de 20.",
      "Las cifras de arriba son botones: llevan a Cocina, Salón, Reservas o Caja.",
    ],
    consejos: [
      "Suena un aviso cuando una mesa llama o pide la cuenta. Si usas «Mis mesas» en el Salón, solo verás y oirás las tuyas.",
      "«Nueva comanda» abre el TPV para tomar nota a quien no pide por QR.",
    ],
  },
  "/admin/salon": {
    resumen: "El plano del local con el estado de cada mesa en tiempo real. Desde aquí se sienta, se sirve, se cobra y se libera.",
    pasos: [
      "Toca una mesa: aparecen sus acciones rápidas (servir, comanda, cobrar, liberar) y, a la derecha, el panel completo.",
      "Para sentar a alguien sin reserva, toca una mesa libre e indica los comensales.",
      "Arrastra una reserva de la franja de arriba hasta su mesa (o tócala y luego toca la mesa) para asignarla.",
      "Al terminar el servicio, «Fin de servicio» enseña lo que queda abierto antes de cerrar caja.",
    ],
    consejos: [
      "«Mis mesas» filtra las mesas que tienes asignadas (se recuerda en este dispositivo).",
      "Los filtros de estado (Libre, Ocupada, Avisos…) resaltan solo esas mesas en el plano.",
      "La vista 3D es solo para orientarse; el día a día es más rápido en 2D.",
    ],
    leyenda: [
      { color: "#56653A", texto: "Libre" },
      { color: "#96442B", texto: "Ocupada" },
      { color: "#1E3557", texto: "Reservada" },
      { color: "#8E7CF0", texto: "Pide la cuenta" },
      { color: "#D2AE78", texto: "Por limpiar" },
      { color: "#1F9D74", texto: "Punto verde: platos listos para servir" },
    ],
  },
  "/admin/tpv": {
    resumen: "Tomar nota a mano: para la barra o para una mesa que no pide por QR. La comanda llega a cocina y barra igual que un pedido del cliente.",
    pasos: [
      "Elige en «Para» la mesa (las ocupadas salen primero) o «Barra (sin mesa)».",
      "Toca los productos; si tienen opciones (punto, guarnición…) se piden al añadirlos.",
      "Ajusta cantidades, añade notas por línea o de la comanda, marca invitaciones con el regalo y aplica descuento si toca.",
      "«Enviar a cocina» la manda a preparar. En barra puedes cobrar en el momento.",
    ],
    consejos: [
      "Los productos «según mercado» piden el precio al añadirlos.",
      "Usa el buscador para ir directo a un producto.",
    ],
  },
  "/admin/cocina": {
    resumen: "La pantalla de cocina y barra (KDS): cada comanda entra en «Nuevos» y avanza hasta «Listos». Cada estación solo mueve sus propias líneas.",
    pasos: [
      "«Aceptar» cuando la veas; «Empezar» al ponerla en marcha; «Listo» cuando está para salir.",
      "Usa las pestañas Cocina / Barra para ver solo lo de tu estación.",
      "El pedido completo no está listo hasta que cocina y barra terminan su parte; entonces sala lo ve para servir.",
    ],
    consejos: [
      "Al empezar el turno toca «Activar sonido»: el navegador no deja sonar sin un primer toque.",
      "«Imprimir al aceptar» saca la comanda en la impresora al aceptarla.",
      "El borde de la comanda pasa a ámbar a los 10 minutos y a rojo a los 20.",
      "«Historial de hoy» recupera comandas ya servidas o canceladas.",
    ],
  },
  "/admin/gastos": {
    resumen: "El control de gastos: cuánto se gasta cada día, semana y mes, en qué y a qué proveedores. Los albaranes se leen con la cámara.",
    pasos: [
      "Elige Día, Semana o Mes arriba y muévete con las flechas. La cifra grande es lo gastado; debajo, si sube o baja frente al periodo anterior.",
      "Para apuntar un albarán, «Foto al albarán» (en el móvil, abajo del todo): se lee solo en el teléfono, revisas lo leído y guardas.",
      "Para encontrar un albarán, escribe en el buscador su número, el proveedor o el CIF: sale al momento, con el total de lo encontrado.",
      "Toca cualquier albarán para ver la foto, corregirlo o borrarlo.",
    ],
    consejos: [
      "Puedes subir varias fotos a la vez: cada albarán se revisa por su cuenta, uno tras otro, y las páginas seguidas de un mismo albarán se juntan en uno. Si alguno ya estaba apuntado, se descarta y te lo dice.",
      "Los conceptos se aprenden: lo que corrijas de un proveedor sale bien la próxima vez que llegue un albarán suyo.",
      "Toca una categoría para ver solo sus albaranes, o un proveedor para ver todos los suyos.",
      "La factura de fin de mes que junta los albaranes: apúntala como «Factura» y marca «Factura de fin de mes». No se suma otra vez al gasto y dice si cuadra con los albaranes apuntados o cuáles faltan.",
      "El buscador mira los últimos 12 meses; «Buscar también en años anteriores» mira todo.",
      "En el ordenador, la tecla «/» lleva directa al buscador.",
    ],
  },
  "/admin/resumen": {
    resumen: "Lo que se recoge en barra cada día: los platos del día para llevar y las botellas de vino encargadas, con su hora y en qué paso está cada encargo.",
    pasos: [
      "Elige el día en la semana: el número de debajo es cuántos encargos se recogen (con un punto rojo si alguno espera respuesta).",
      "Las dos tarjetas dicen cuántos platos y cuántas botellas hay que preparar, y cuántos están sin aceptar, en marcha, listos o entregados.",
      "Toca una tarjeta o un encargo para ir a Pedidos o a Encargos de vino y aceptarlo, prepararlo o cobrarlo allí.",
    ],
    consejos: [
      "La franja roja de arriba avisa de los encargos que aún esperan respuesta, de hoy o de los próximos días.",
      "Se actualiza solo cuando entra o cambia un encargo.",
    ],
  },
  "/admin/reservas": {
    resumen: "Las reservas del día por horas y en línea de tiempo por mesa: alta, edición, asignación de mesas y seguimiento.",
    pasos: [
      "Crea una reserva con nombre, teléfono, personas, hora y espacio.",
      "Asígnale mesa: si choca con otra reserva se avisa.",
      "Cambia el estado al llegar: Confirmada → Sentada (sienta sus mesas en el Salón), o No-show / Cancelada.",
    ],
    consejos: [
      "Las reservas sin mesa también aparecen arriba del plano del Salón para arrastrarlas a su sitio.",
    ],
  },
  "/admin/pedidos": {
    resumen: "Los pedidos para recoger de hoy, ordenados por la hora a la que vienen. Se actualiza solo y suena cuando entra uno nuevo.",
    pasos: [
      "«Aceptar pedido» en cuanto lo veas: pasa a Preparando y cocina se pone con él.",
      "«Está listo» cuando la bolsa está preparada.",
      "Cuando llega el cliente: si ya pagó online, «Entregado»; si no, cobra con «Efectivo» o «Tarjeta» y se entrega a la vez.",
    ],
    consejos: [
      "Toca «Activar sonido» al empezar: el navegador no deja sonar sin un primer toque.",
      "El botón del teléfono llama al cliente directamente.",
      "La hora sale en rojo si ya ha pasado y el pedido aún no está listo.",
    ],
    leyenda: [
      { color: "#96442B", texto: "Nuevo: falta aceptarlo" },
      { color: "#D2AE78", texto: "Preparando" },
      { color: "#56653A", texto: "Listo para recoger" },
    ],
  },
  "/admin/encargos": {
    resumen: "Los encargos de vino para llevar que entran desde la carta de vinos de la web. Sin fecha ni pago online: se preparan, se avisa al cliente y se cobran al recogerlos.",
    pasos: [
      "«Confirmar» en cuanto lo veas: el cliente ve en su enlace que lo estás preparando.",
      "«Está listo» cuando tengas las botellas apartadas: sale el WhatsApp para avisarle, ya escrito y con el total.",
      "Cuando venga a por él, cóbralo como cualquier venta y pulsa «Entregado».",
    ],
    consejos: [
      "«Para pedir» suma las botellas de cada vino de los encargos sin preparar: lo que hay que sacar de la bodega o pedir al proveedor.",
      "Si falta un vino, llama al cliente para cambiarlo; si no se puede servir, «Anular encargo» y avísale con el mensaje que sale.",
      "El precio es el de la carta en el momento de encargar. Para cerrar los encargos de la web después de Navidad, avisa a quien mantiene la web.",
    ],
    leyenda: [
      { color: "#96442B", texto: "Nuevo: falta confirmarlo" },
      { color: "#D2AE78", texto: "Preparando" },
      { color: "#56653A", texto: "Listo para recoger" },
    ],
  },
  "/admin/menu-del-dia": {
    resumen: "El menú del día en un minuto desde el móvil: fecha, precio, qué incluye y los platos. La web se actualiza al momento.",
    pasos: [
      "Elige la fecha.",
      "Escribe primeros, segundos y postres (o pulsa «Copiar del último menú» y cambia lo necesario).",
      "Guarda: la web muestra «actualizado hoy a las…».",
    ],
  },
  "/admin/carta": {
    resumen: "Categorías y productos de la carta: lo que ve el cliente en la web, en el QR y en el TPV.",
    pasos: [
      "Edita nombre, precio, descripción, foto, alérgenos y si va a cocina o a barra.",
      "Añade opciones (punto de la carne, guarnición…) con su suplemento.",
      "Marca «Agotado» con un toque: desaparece al momento del QR y de la web.",
    ],
    consejos: [
      "La estación (cocina o barra) decide en qué pantalla aparece cada línea de la comanda.",
    ],
  },
  "/admin/avisos": {
    resumen: "Avisos en el móvil o la tablet cuando entra algo por la web: reservas (comedor, El Despacho, menús para recoger), pedidos para recoger, encargos de vino, gente que se apunta a eventos y presupuestos.",
    pasos: [
      "Abre esta página en el móvil que tiene que recibirlos y pulsa «Activar avisos en este dispositivo». Acepta el permiso.",
      "En iPhone, primero instala el panel: Safari → Compartir → «Añadir a pantalla de inicio», y ábrelo desde ese icono.",
      "Enciende o apaga cada tipo de aviso con su interruptor. Vale para todos los dispositivos.",
    ],
    consejos: ["«Enviar un aviso de prueba» comprueba que todo llega. Si no suena, revisa que el móvil no esté en silencio o en No molestar."],
  },
  "/admin/eventos": {
    resumen: "Tardeos, partidos y celebraciones de todo el año. Los publicados salen en la agenda (/eventos); uno de ellos, el que elijas, sale además como aviso al entrar en la web.",
    pasos: [
      "Mete los eventos del año con fecha, cartel o fotos, precio y aforo. Si quieres que no se vea aún, desmarca «Publicado».",
      "Si el día tiene varias partes (actuación a mediodía, DJ por la tarde), añádelas en «Programa del día», cada una con su hora y su cartel.",
      "Pulsa «Anunciar» en el evento que quieras promocionar: sale como aviso al entrar en la web y se quita del que estuviera anunciado.",
    ],
  },
  "/admin/contabilidad": {
    resumen: "Ventas y gastos juntos. «Resumen» cruza el mes: lo vendido, lo gastado, la diferencia y el IVA soportado. «Ventas» son los informes (por día, hora, producto, camarero y mesa). «Gastos» guarda albaranes, facturas y tickets.",
    pasos: [
      "En «Resumen», elige el mes con las flechas.",
      "En «Ventas», elige el periodo, revisa las gráficas y exporta a CSV o imprime el informe.",
      "En «Gastos», pulsa «Hacer foto» (o sube una foto o un PDF), revisa proveedor, fecha, total e IVA con la foto al lado y guarda.",
    ],
    consejos: [
      "El lector de gastos reconoce al proveedor por su CIF la próxima vez y le pone su categoría.",
      "Exporta los gastos del mes en CSV para la gestoría.",
    ],
  },
  "/admin/caja": {
    resumen: "El arqueo al final del turno: compara el efectivo que debería haber con el contado y guarda el cierre.",
    pasos: [
      "Comprueba que no queda nada pendiente de cobro.",
      "Indica el fondo inicial y cuenta el efectivo (por billetes y monedas o el total).",
      "Revisa el descuadre y cierra. Se puede imprimir el arqueo.",
    ],
    consejos: ["Los cierres anteriores quedan en el historial de abajo."],
  },
  "/admin/fidelizacion": {
    resumen: "Premios para clientes habituales. Viene apagada: al activarla, las reservas reconocen al cliente por su teléfono y cada N visitas se le concede un premio.",
    pasos: [
      "Activa la fidelización.",
      "Define cada cuántas visitas hay premio y cuál es.",
    ],
  },
  "/admin/mesas": {
    resumen: "Las zonas y mesas del local, su sitio en el plano y sus códigos QR.",
    pasos: [
      "Crea zonas y mesas con capacidad y forma.",
      "Coloca cada mesa en el plano (desbloquea la zona para moverla).",
      "Imprime los QR en lote desde «Imprimir QR» a escala 100 %.",
    ],
    consejos: [
      "Si un QR se filtra o se pierde, regéneralo: el impreso deja de funcionar y hay que imprimir el nuevo.",
    ],
  },
  "/admin/configuracion": {
    resumen: "Ajustes del local: horario, recogida por franjas, pagos, reservas online, datos fiscales y TicketBAI. Todo lo nuevo viene apagado.",
    pasos: [
      "Revisa cada bloque y guarda.",
      "El horario que pongas aquí sustituye al publicado en la web.",
    ],
  },
};

/** Ayuda de la ruta actual (prefijo más largo: /admin/mesas/qr → /admin/mesas). */
export function ayudaDe(pathname: string): AyudaSeccion | null {
  const clave = Object.keys(AYUDA)
    .sort((a, b) => b.length - a.length)
    .find((k) => pathname === k || (k !== "/admin" && pathname.startsWith(`${k}/`)));
  return clave ? AYUDA[clave]! : null;
}
