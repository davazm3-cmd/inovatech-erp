// Una instalación es un solo laboratorio y su identificador vive en la base (laboratory_context), no en el código. En
// desarrollo la configuración trae el del laboratorio de ejemplo y aquí se comprueba que coincida.
export async function resolverLaboratorio(db, config) {
 const lab = (await db.query('SELECT id,environment FROM laboratory_context')).rows;
 if (lab.length !== 1) throw new Error('Laboratorio no configurado: ejecute la instalación (npm run instalar) o, en desarrollo, la semilla.');
 if (config.labId && config.labId !== lab[0].id) throw new Error('El laboratorio de la base no es el de esta configuración.');
 // Una configuración de desarrollo nunca abre un laboratorio de producción, ni al revés.
 if (lab[0].environment !== config.environment) throw new Error(`El laboratorio es de ${lab[0].environment} y la configuración de ${config.environment}.`);
 return Object.freeze({...config, labId: lab[0].id});
}
