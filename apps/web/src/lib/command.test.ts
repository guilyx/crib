import { describe, expect, it } from 'vitest'
import { check, parse, schema, type Context } from './command'

const ctx: Context = {
  rooms: [
    { id: 'r1', name: 'Séjour', type: 'living' },
    { id: 'r2', name: 'Chambre 1', type: 'bedroom' },
    { id: 'r3', name: 'Chambre parentale', type: 'bedroom' },
    { id: 'r4', name: 'Cuisine', type: 'kitchen' },
  ],
  models: [{ id: 'm1', name: 'Fauteuil rouge' }],
}
const p = (s: string) => parse(s, ctx)

describe('the assistant reads', () => {
  it.each([
    ['canapé 2 m face à la fenêtre', { do: 'add', item: 'sofa_3', width: 2, face: 'window' }],
    ['Add a 1.6 m sofa facing the window', { do: 'add', item: 'sofa_2', width: 1.6, face: 'window' }],
    ['ajoute un canapé 3 places dans le séjour', { do: 'add', item: 'sofa_3', room: 'r1' }],
    ['mets deux chaises dans la cuisine', { do: 'add', item: 'dining_chair', qty: 2, room: 'r4' }],
    ['add 4 chairs to the kitchen', { do: 'add', item: 'dining_chair', qty: 4, room: 'r4' }],
    ['une table basse', { do: 'add', item: 'coffee_table' }],
    ['a coffee table', { do: 'add', item: 'coffee_table' }],
    ['un lit double dans la chambre parentale', { do: 'add', item: 'bed_double', room: 'r3' }],
    ['bureau dans la chambre 1 face à la porte', { do: 'add', item: 'desk', room: 'r2', face: 'door' }],
    ['lit de 1m80', { do: 'add', item: 'bed_king', width: 1.8 }],
    ['un tapis de 200 cm', { do: 'add', item: 'rug', width: 2 }],
    ['ajoute mon fauteuil rouge', { do: 'add', item: 'model:m1' }],
    ['meuble la chambre parentale', { do: 'furnish', room: 'r3' }],
    ['Furnish the kitchen', { do: 'furnish', room: 'r4' }],
    ['meubler', { do: 'furnish' }],
    ['ajoute un meuble TV', { do: 'add', item: 'tv_unit' }],
    ['supprime la table basse', { do: 'remove', item: 'coffee_table' }],
    ['remove the chairs in the kitchen', { do: 'remove', item: 'dining_chair', room: 'r4' }],
    ['style loft dans la cuisine', { do: 'style', style: 'loft', room: 'r4' }],
    ['make it nordic', { do: 'style', style: 'nordic' }],
    ['va dans la cuisine', { do: 'go', room: 'r4' }],
    ['take me to the bedroom', { do: 'go', room: 'r2' }],
    ['vue plan', { do: 'mode', mode: 'plan' }],
    ['3D', { do: 'mode', mode: 'design' }],
    ['exporte en PDF', { do: 'export', format: 'pdf' }],
    ['download the dxf', { do: 'export', format: 'dxf' }],
    ['export for Revit', { do: 'export', format: 'ifc' }],
    ['loft style', { do: 'style', style: 'loft' }],
    ['plan view', { do: 'mode', mode: 'plan' }],
    ['4 chairs in the kitchen', { do: 'add', item: 'dining_chair', qty: 4, room: 'r4' }],
    ['annule', { do: 'undo' }],
    ['redo', { do: 'redo' }],
    ['I want a lamp in the bedroom', { do: 'add', item: 'floor_lamp', room: 'r2' }],
    ['3-seat sofa against the wall', { do: 'add', item: 'sofa_3' }],
  ])('%s', (s, want) => expect(p(s)).toEqual(want))

  it('says when it does not know', () => {
    expect(p('quel temps fait-il ?')).toBeNull()
    expect(p('supprime le truc')).toBeNull()
    expect(p('could you brighten things up a bit near the bed')).toBeNull() // a piece named, not asked for
    expect(p('il fait sombre à côté du canapé')).toBeNull()
  })
})

describe('a model’s answer', () => {
  it('is kept only within this project', () => {
    expect(check({ do: 'add', item: 'sofa_2', room: 'r1', qty: 3, face: 'window', width: 2 }, ctx)).toEqual({ do: 'add', item: 'sofa_2', room: 'r1', qty: 3, face: 'window', width: 2 })
    expect(check({ do: 'add', item: 'rocket' }, ctx)).toBeNull()
    expect(check({ do: 'add', item: 'sofa_2', room: 'nowhere', qty: 1e9, width: 99 }, ctx)).toEqual({ do: 'add', item: 'sofa_2', qty: 12 })
    expect(check({ do: 'rm -rf' }, ctx)).toBeNull()
    expect(check({ do: 'export', format: 'exe' }, ctx)).toBeNull()
    expect(check('furnish', ctx)).toBeNull()
  })

  it('is asked for in a schema that lists this project’s pieces and rooms', () => {
    const s = schema(ctx)
    expect(s.properties.room.enum).toEqual(['r1', 'r2', 'r3', 'r4'])
    expect(s.properties.item.enum).toContain('model:m1')
  })
})
