# FireServiceRota

Reciba sus alertas de **FireServiceRota** y **BrandweerRooster** en Gladys, vea si está de guardia e indique a su parque si acude — desde un panel, una escena o un interruptor. La integración hace lo mismo que la integración FireServiceRota de Home Assistant.

> **Atención:** nunca dependa solo de Gladys para ser alertado de una llamada de emergencia. Conserve su buscapersonas o la aplicación oficial.

## Instalación

1. En Gladys, abra **Integraciones** y luego la tienda de integraciones externas.
2. Busque **FireServiceRota** y haga clic en **Instalar**.
3. Espere a que arranque el contenedor: la integración aparece en la lista.

## Configuración

Abra la pestaña **Configuración** de la integración:

- **Plataforma**: `BrandweerRooster` (Países Bajos, brandweerrooster.nl) o `FireServiceRota` (internacional, fireservicerota.co.uk) — el sitio que usa su parque de bomberos.
- **Usuario** y **Contraseña**: la cuenta de la aplicación.
- **Intervalo de actualización de la guardia**: frecuencia de lectura de su guardia y su respuesta (60 s por defecto). Las intervenciones llegan siempre en tiempo real.

Guarde y haga clic en **Probar la conexión**: Gladys responde con su nombre e indica si está de guardia. El estado de conexión de la integración se pone en verde.

La contraseña solo se envía a la plataforma elegida. Si se rechaza, Gladys deja de intentarlo (para no bloquear su cuenta) hasta que cambie la configuración.

## Dispositivos

En **Descubrimiento**, añada el dispositivo **FireServiceRota _su nombre_**. Tiene cuatro funciones:

| Función           | Contenido                                                               |
| ----------------- | ----------------------------------------------------------------------- |
| On duty           | `1` cuando está de guardia según el cuadrante, `0` si no (solo lectura) |
| Last incident     | Texto de la última alerta, recibido en tiempo real                      |
| Incident address  | Dirección de la última alerta                                           |
| Incident response | Su respuesta: `1` = acudo (confirmar), `0` = no acudo (rechazar)        |

Cambiar **Incident response** envía su respuesta a la plataforma. Como en Home Assistant, solo se puede responder durante la guardia y mientras la intervención admita respuestas (`can_respond_until`, o 30 minutos después de la alerta).

## Escenas y paneles

**Disparadores de escena**

- **Nueva intervención**: se le ha enviado una alerta. Filtro por prioridad (A1, A2, B1, B2). Variables: texto, prioridad, tipo, dirección, latitud, longitud, ID de la intervención, hora de la alerta, mensaje hablado (URL MP3), modo de respuesta.
- **Intervención actualizada**: la intervención ha cambiado (nueva dirección, prioridad o texto). Mismas variables.
- **Inicio o fin de guardia**: filtro sobre el inicio o el fin. Variables: guardia, función asignada, hora de fin.
- **Conexión con FireServiceRota perdida**: Gladys ya no puede recibir sus alertas (alertas en tiempo real caídas durante más de un minuto, servicio no disponible, inicio de sesión rechazado). Variable: causa.

Ejemplo: con **Nueva intervención** de prioridad A1, encender las luces del pasillo y anunciar `{{triggerEvent.data.body}}` en el altavoz.

**Acciones de escena**

- **Responder a la intervención**: «Acudo» o «No acudo» a la intervención en curso. Salidas: respuesta enviada (verdadero/falso), respuesta registrada, ID de la intervención. Una respuesta imposible (sin intervención, fuera de guardia, demasiado tarde) no es un error: compruebe la salida **Respuesta enviada**.
- **Actualizar el estado de guardia**: lee su guardia ahora. Salidas: de guardia, función asignada, hora de fin de guardia, respuesta a la intervención.

**Widget del panel**

El widget **FireServiceRota** muestra la última intervención (texto, dirección, prioridad, hora), su guardia (hasta cuándo, con qué función), su respuesta y la conexión. Mientras la intervención admita respuestas, dos botones **Acudo** / **No acudo** envían su respuesta tras una confirmación.

## Ayuda

¿Una pregunta o un problema? Pregunte en el [foro de la comunidad de Gladys](https://community.gladysassistant.com) o abra una issue en el [repositorio de GitHub](https://github.com/prohand/gladys-fireservicerota/issues).
