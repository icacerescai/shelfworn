// The desktop program as it is, opened by try-room.mjs with the room behind the shelf: what no menu has yet is written where the page looks for it, before the page is seen.
import { app } from 'electron'

const room = process.env.SHELFWORN_ROOM ?? 'room'
app.on('web-contents-created', (_, contents) => {
  contents.once('did-finish-load', () => {
    void contents.executeJavaScript(`(() => {
      const wants = { backdrop: ${JSON.stringify(room)}, tutorial: 'done' }
      if (Object.entries(wants).every(([key, value]) => localStorage.getItem(key) === value)) return
      for (const [key, value] of Object.entries(wants)) localStorage.setItem(key, value)
      localStorage.getItem('view') ?? localStorage.setItem('view', 'arc')
      location.reload()
    })()`).catch(console.error)
  })
})
await import('../../desktop/main.mjs')
